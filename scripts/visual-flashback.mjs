#!/usr/bin/env node

import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { openPlaywrightBrowser, waitUntil } from "./lib/playwright-browser.mjs";

const appUrl = process.env.APP_URL ?? "http://localhost:3000";
const screenshotRoot = process.env.FLASHBACK_SCREENSHOTS ?? tmpdir();

const newestHeroes = {
  family: "order",
  cards: [
    {
      key: "kez",
      name: "Kez",
      context: "Katana",
      image: "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/kez.png",
    },
    {
      key: "largo",
      name: "Largo",
      context: "Bard",
      image: "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/largo.png",
    },
    {
      key: "muerta",
      name: "Muerta",
      context: "The Veil",
      image: "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/muerta.png",
    },
    {
      key: "ringmaster",
      name: "Ringmaster",
      context: "Circus",
      image: "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/ringmaster.png",
    },
  ],
};

const fixtures = {
  order: {
    game: "flashback",
    question: {
      kind: "flashback-choice",
      category: "History",
      eyebrow: "The newest four",
      prompt: "Put these heroes in the order they were added.",
      answers: ["", "", "", ""],
      answerMode: "flashback-order",
      flashback: newestHeroes,
      image: {
        src: "https://cdn.steamstatic.com/apps/dota2/images/dota_react/global/dota2_logo_symbol.png",
        alt: "Dota 2",
        kind: "item",
      },
    },
    reveal: {
      correctIndex: 0,
      correctAnswerKey: "order-v1:muerta,ringmaster,kez,largo",
      explanation: "Muerta, Ringmaster, Kez, then Largo.",
      orderValues: newestHeroes.cards.map((card) => ({ key: card.key, label: card.context })),
    },
  },
  year: {
    game: "flashback",
    question: {
      kind: "flashback-choice",
      category: "History",
      eyebrow: "The year",
      prompt: "What year did The International first run?",
      answers: ["", "", "", ""],
      answerMode: "flashback-year",
      flashback: { family: "year", yearMin: 2009, yearMax: new Date().getFullYear() },
      image: {
        src: "/arcade/flashback/originals/international.svg",
        alt: "The International tournament card",
        kind: "hero",
      },
    },
    reveal: {
      correctIndex: 1,
      correctAnswerKey: "year-v1:2011",
      explanation: "TI1 was at Gamescom in 2011.",
    },
  },
  winner: {
    game: "flashback",
    question: {
      kind: "flashback-choice",
      category: "Esports",
      eyebrow: "KeyArena 2017",
      prompt: "Who won The International 2017 at KeyArena?",
      answers: ["Newbee", "Team Liquid", "LGD Gaming", "Virtus.pro"],
      flashback: { family: "choice" },
      image: {
        src: "/arcade/flashback/originals/international.svg",
        alt: "The International tournament card",
        kind: "item",
      },
    },
    reveal: {
      correctIndex: 1,
      explanation: "Liquid swept Newbee 3-0.",
      media: {
        src: "/arcade/flashback/originals/winner-team-liquid.svg",
        alt: "Team Liquid winner card",
        caption: "Team Liquid · TI7",
        kind: "mark",
      },
    },
  },
};

const browser = await openPlaywrightBrowser({ viewport: { width: 1440, height: 1000 } });
const { page } = browser;

async function screenshot(filePath) {
  await mkdir(screenshotRoot, { recursive: true });
  await page.screenshot({ path: join(screenshotRoot, basename(filePath)) });
}

async function yearLockAccessibleName() {
  const object = await page.send("Runtime.evaluate", {
    expression: `document.querySelector('[data-testid="flashback-year-lock"]')`,
  });
  const objectId = object.result.objectId;
  try {
    const tree = await page.send("Accessibility.getPartialAXTree", { objectId, fetchRelatives: false });
    return tree.nodes.find((node) => node.role?.value === "button")?.name?.value;
  } finally {
    await page.send("Runtime.releaseObject", { objectId });
  }
}

async function applyAndWait(kind, phase, extra, condition) {
  await page.evaluate(`(() => {
    window.__flashbackVisual = ${JSON.stringify({ kind, phase, ...extra })};
    window.dispatchEvent(new Event("focus"));
    return true;
  })()`);
  await waitUntil(
    async () => {
      if (await page.evaluate(condition)) return true;
      await page.evaluate(`window.dispatchEvent(new Event("focus")); true`);
      return false;
    },
    { timeout: 20_000, interval: 100, message: `Timed out waiting for flashback ${kind}/${phase}` },
  );
  await page.evaluate(`new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))`);
}

try {
  await page.addInitScript(`(() => {
    const fixtures = ${JSON.stringify(fixtures)};
    const originalFetch = window.fetch.bind(window);
    window.__flashbackVisual = null;
    Object.defineProperty(HTMLMediaElement.prototype, "play", {
      configurable: true,
      value() { return Promise.resolve(); }
    });
    window.fetch = async (...args) => {
      const response = await originalFetch(...args);
      const state = window.__flashbackVisual;
      const input = args[0];
      const requestUrl = typeof input === "string" || input instanceof URL ? String(input) : input?.url;
      const requestPath = requestUrl ? new URL(requestUrl, location.href).pathname : "";
      if (!state || requestPath !== "/api/rounds") return response;
      const fixture = fixtures[state.kind];
      if (!fixture) return response;
      const payload = await response.clone().json();
      if (!payload?.round || !payload?.room) return response;
      const now = Date.now();
      const reveal = state.phase === "reveal";
      payload.serverNow = now;
      payload.round = {
        ...payload.round,
        id: "visual-flashback-" + state.kind + (reveal ? "-reveal" : "") + (state.variant ? "-" + state.variant : ""),
        phase: reveal ? "reveal" : "answering",
        game: "flashback",
        startedAt: now - 3_000,
        answerDeadline: reveal ? now - 1_000 : now + 12_000,
        revealDeadline: now + 6_000,
        answerDuration: 15_000
      };
      payload.questionRevision = "visual-flashback-" + state.kind + ":" + state.phase + ":" + now;
      payload.question = {
        id: "visual-flashback-" + state.kind + (reveal ? "-reveal" : "") + (state.variant ? "-" + state.variant : ""),
        game: "flashback",
        difficulty: 2,
        clueStage: 1,
        ...fixture.question,
        reveal: reveal ? fixture.reveal : null
      };
      payload.presence = { activePlayers: 4 };
      payload.crowd = {
        counts: reveal ? [0, 3, 1, 0] : [0, 0, 0, 0],
        total: 4,
        positions: [],
        keyCounts: [],
        scoreSummary: reveal ? { correctCount: 3, average: 140, best: 180, playerPoints: 160 } : null
      };
      payload.playerVote = state.kind === "order"
        ? (reveal || state.locked
          ? { answerIndex: 0, answerKey: "order-v1:kez,largo,muerta,ringmaster", submittedAt: now - 1_000 }
          : null)
        : state.kind === "year"
          ? ((reveal || state.locked) && state.yearAnswer !== null
            ? { answerIndex: 1, answerKey: "year-v1:" + (state.yearAnswer ?? 2011), submittedAt: now - 1_000 }
            : null)
          : { answerIndex: 1, submittedAt: now - 1_000 };
      payload.playerReport = null;
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
      });
    };
  })()`);

  await page.goto(`${appUrl}/play`, { waitUntil: "load" });
  await page.waitFor(`document.querySelector("main")?.dataset.clientReady === "true"`, 20_000);
  const startButton = await page.evaluate(`Boolean(document.querySelector('[data-testid="start-arcade"]'))`);
  if (startButton) {
    await page.evaluate(`document.querySelector('[data-testid="start-arcade"]')?.click()`);
  }
  await page.waitFor(
    `location.pathname === "/play" && (document.querySelector("main")?.dataset.phase === "answering" || document.querySelector("main")?.dataset.phase === "reveal")`,
    40_000,
  );
  await page.evaluate("document.fonts.ready.then(() => true)");

  await applyAndWait(
    "order",
    "answering",
    {},
    `document.querySelector("main")?.dataset.roundId === "visual-flashback-order" && document.querySelectorAll('[data-testid="flashback-order-card"]').length === 4`,
  );
  const orderBefore = await page.evaluate(`(() => {
    const cards = [...document.querySelectorAll('[data-testid="flashback-order-card"]')].map((card) => {
      const box = card.getBoundingClientRect();
      const name = card.querySelector("strong");
      const context = card.querySelector("small");
      const art = card.querySelector("img");
      const nameBox = name?.getBoundingClientRect();
      const contextBox = context?.getBoundingClientRect();
      const artBox = art?.getBoundingClientRect();
      const nameStyle = name ? getComputedStyle(name) : null;
      return {
        text: name?.textContent ?? "",
        context: context?.textContent ?? "",
        font: nameStyle?.fontFamily ?? "",
        fontSize: nameStyle ? Number.parseFloat(nameStyle.fontSize) : 0,
        x: Math.round(box.x),
        y: Math.round(box.y),
        w: Math.round(box.width),
        h: Math.round(box.height),
        artW: Math.round(artBox?.width ?? 0),
        artH: Math.round(artBox?.height ?? 0),
        nameBottom: Math.round(nameBox?.bottom ?? 0),
        contextTop: Math.round(contextBox?.top ?? 0),
        nameOverlapsArt: Boolean(
          nameBox && artBox && nameBox.top < artBox.bottom - 4 && nameBox.bottom > artBox.top + 4,
        ),
      };
    });
    return {
      cards,
      extraMarks: document.querySelectorAll('[data-testid="flashback-order-card"] em').length,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  })()`);
  await screenshot("/tmp/flashback-order-answering.png");

  await page.evaluate(`document.querySelectorAll('[data-testid="flashback-order-card"]')[0]?.click()`);
  await page.waitFor(
    `document.querySelectorAll('[data-testid="flashback-order-card"][data-selected="true"]').length === 1`,
  );
  const orderAfterPick = await page.evaluate(`(() => {
    const cards = [...document.querySelectorAll('[data-testid="flashback-order-card"]')].map((card) => {
      const box = card.getBoundingClientRect();
      return { x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height) };
    });
    return cards;
  })()`);
  await screenshot("/tmp/flashback-order-picked.png");

  await applyAndWait(
    "order",
    "reveal",
    { locked: true },
    `document.querySelector("main")?.dataset.phase === "reveal" && Boolean(document.querySelector('[data-testid="flashback-order-sequence"]'))`,
  );
  const orderReveal = await page.evaluate(`(() => {
    const rows = [...document.querySelectorAll('[data-testid="flashback-order-sequence"] li')].map((row) => {
      const name = row.querySelector("strong");
      const context = row.querySelector("small");
      const index = row.querySelector("i");
      const nameBox = name?.getBoundingClientRect();
      const contextBox = context?.getBoundingClientRect();
      const indexBox = index?.getBoundingClientRect();
      return {
        name: name?.textContent ?? "",
        context: context?.textContent ?? "",
        clipped: Boolean(name && name.scrollWidth > name.clientWidth + 1),
        contextUnderIndex: Boolean(
          contextBox && indexBox && contextBox.top > indexBox.bottom - 2 && contextBox.left < indexBox.right,
        ),
        fontSize: name ? Number.parseFloat(getComputedStyle(name).fontSize) : 0,
      };
    });
    const yours = [...document.querySelectorAll('[data-testid="flashback-order-board"] [data-yours="true"] strong')].map(
      (node) => node.textContent,
    );
    const stage = document.querySelector('[class*="gameStage"]') ?? document.querySelector("main");
    const panel = document.querySelector('[data-testid="reveal-panel"]');
    const stageBox = stage?.getBoundingClientRect();
    const panelBox = panel?.getBoundingClientRect();
    return {
      rows,
      yours,
      panelVisible: Boolean(
        panelBox && stageBox && panelBox.bottom <= stageBox.bottom + 1 && panelBox.top >= stageBox.top - 1,
      ),
    };
  })()`);
  await screenshot("/tmp/flashback-order-reveal.png");

  await applyAndWait(
    "year",
    "answering",
    {},
    `document.querySelector("main")?.dataset.roundId === "visual-flashback-year" && Boolean(document.querySelector('[data-testid="flashback-year-slider"]'))`,
  );
  const yearBefore = await page.evaluate(`(() => {
    const slider = document.querySelector('[data-testid="flashback-year-slider"]');
    const board = document.querySelector('[data-testid="flashback-year-board"]');
    const box = board?.getBoundingClientRect();
    return {
      min: slider?.min,
      max: slider?.max,
      currentYear: String(new Date().getFullYear()),
      height: Math.round(box?.height ?? 0),
      answers: document.querySelectorAll('[data-testid="arcade-answer"]').length,
      ticks: document.querySelectorAll('[data-testid="flashback-year-tick"]').length,
      helper: document.body.innerText.includes("Slide to the year, then press Lock"),
      lock: Boolean(document.querySelector('[data-testid="flashback-year-lock"]')),
      lockDisabled: document.querySelector('[data-testid="flashback-year-lock"]')?.disabled,
    };
  })()`);
  await page.evaluate(`(() => {
    const slider = document.querySelector('[data-testid="flashback-year-slider"]');
    if (!slider) return false;
    slider.value = "2011";
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  })()`);
  await page.evaluate(`(() => {
    const slider = document.querySelector('[data-testid="flashback-year-slider"]');
    slider?.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
    return true;
  })()`);
  const yearAfterSlide = await page.evaluate(`({
    locked: document.querySelector('[data-testid="flashback-year-board"]')?.dataset.locked,
    readout: document.querySelector('[data-testid="flashback-year-readout"]')?.textContent,
    lockLabel: document.querySelector('[data-testid="flashback-year-lock"]')?.innerText?.trim(),
  })`);
  yearAfterSlide.lockAccessibleName = await yearLockAccessibleName();
  await page.evaluate(`(() => {
    document.querySelector('[data-testid="flashback-year-lock"]')?.click();
    if (window.__flashbackVisual) window.__flashbackVisual.locked = true;
    window.dispatchEvent(new Event("focus"));
    return true;
  })()`);
  await page.waitFor(`document.querySelector('[data-testid="flashback-year-board"]')?.dataset.locked === "true"`);
  const yearAfterPick = await page.evaluate(`(() => {
    const board = document.querySelector('[data-testid="flashback-year-board"]');
    const slider = document.querySelector('[data-testid="flashback-year-slider"]');
    return {
      locked: board?.dataset.locked,
      readout: document.querySelector('[data-testid="flashback-year-readout"]')?.textContent,
      value: slider?.value,
      height: Math.round(board?.getBoundingClientRect().height ?? 0),
      lockLabel: document.querySelector('[data-testid="flashback-year-lock"]')?.innerText?.trim(),
      lockDisabled: document.querySelector('[data-testid="flashback-year-lock"]')?.disabled,
    };
  })()`);
  yearAfterPick.lockAccessibleName = await yearLockAccessibleName();
  await screenshot("/tmp/flashback-year-answering.png");

  await applyAndWait(
    "year",
    "reveal",
    {},
    `document.querySelector("main")?.dataset.phase === "reveal" && document.querySelector('[data-testid="flashback-year-board"]')?.dataset.correctYear === "2011"`,
  );
  const yearReveal = await page.evaluate(`(() => {
    const board = document.querySelector('[data-testid="flashback-year-board"]');
    return {
      readout: document.querySelector('[data-testid="flashback-year-readout"]')?.textContent,
      correctYear: board?.dataset.correctYear,
      height: Math.round(board?.getBoundingClientRect().height ?? 0),
      panelVisible: Boolean(document.querySelector('[data-testid="reveal-panel"]')),
    };
  })()`);
  await screenshot("/tmp/flashback-year-reveal.png");

  await applyAndWait(
    "winner",
    "answering",
    {},
    `document.querySelector("main")?.dataset.roundId === "visual-flashback-winner" && document.querySelector("main")?.dataset.phase === "answering"`,
  );
  const winnerAnswering = await page.evaluate(`({
    strip: Boolean(document.querySelector('[data-testid="flashback-reveal-media"]')),
    leak: document.body.innerHTML.includes("winner-team-liquid"),
    art: document.querySelector('[data-testid="question-artwork"] img')?.currentSrc ?? "",
  })`);
  await screenshot("/tmp/flashback-winner-answering.png");

  const artBefore = await page.evaluate(`(() => {
    const art = document.querySelector('[data-testid="question-artwork"]');
    const box = art?.getBoundingClientRect();
    return { w: Math.round(box?.width ?? 0), h: Math.round(box?.height ?? 0), x: Math.round(box?.x ?? 0), y: Math.round(box?.y ?? 0) };
  })()`);

  await applyAndWait(
    "winner",
    "reveal",
    {},
    `(() => {
      const img = document.querySelector('[data-testid="flashback-reveal-media"] img');
      return document.querySelector("main")?.dataset.phase === "reveal" && Boolean(img && img.complete && img.naturalWidth > 0);
    })()`,
  );
  const winnerReveal = await page.evaluate(`(() => {
    const art = document.querySelector('[data-testid="question-artwork"]');
    const img = document.querySelector('[data-testid="flashback-reveal-media"] img');
    const box = art?.getBoundingClientRect();
    return {
      strip: Boolean(document.querySelector('[data-testid="flashback-reveal-media"]')),
      src: img?.currentSrc || img?.src || "",
      alt: img?.alt || "",
      w: Math.round(box?.width ?? 0),
      h: Math.round(box?.height ?? 0),
      x: Math.round(box?.x ?? 0),
      y: Math.round(box?.y ?? 0),
    };
  })()`);
  await screenshot("/tmp/flashback-winner-reveal.png");

  await page.setViewport(390, 844);
  await page.waitFor(`window.innerWidth === 390`);
  await page.evaluate(`new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))`);
  const winnerMobile = await page.evaluate(`(() => {
    const art = document.querySelector('[data-testid="question-artwork"]');
    const box = art?.getBoundingClientRect();
    return {
      w: Math.round(box?.width ?? 0),
      h: Math.round(box?.height ?? 0),
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  })()`);
  await screenshot("/tmp/flashback-winner-reveal-mobile.png");

  const yearRevealCases = [];
  for (const [width, height] of [
    [320, 568],
    [1440, 1000],
  ]) {
    await page.setViewport(width, height);
    await page.waitFor(`window.innerWidth === ${width}`);
    for (const [scenario, yearAnswer] of [
      ["unanswered", null],
      ["wrong", 2017],
      ["correct", 2011],
    ]) {
      const variant = `${width}-${scenario}`;
      await applyAndWait(
        "year",
        "reveal",
        { variant, yearAnswer },
        `document.querySelector("main")?.dataset.roundId === ${JSON.stringify(`visual-flashback-year-reveal-${variant}`)}`,
      );
      const state = await page.evaluate(`(() => {
        const board = document.querySelector('[data-testid="flashback-year-board"]');
        board?.scrollIntoView({ block: "center" });
        return {
          readout: document.querySelector('[data-testid="flashback-year-readout"]')?.textContent,
          label: document.querySelector('[data-testid="flashback-year-answer-label"]')?.textContent ?? null,
          yourAnswer: document.querySelector('[data-testid="flashback-year-your-answer"]')?.textContent ?? null,
          slider: Boolean(document.querySelector('[data-testid="flashback-year-slider"]')),
          lock: Boolean(document.querySelector('[data-testid="flashback-year-lock"]')),
          overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          explanation: document.querySelector('[data-testid="reveal-explanation"]')?.textContent ?? null,
        };
      })()`);
      yearRevealCases.push({ width, height, scenario, yearAnswer, ...state });
      await screenshot(`/tmp/flashback-year-${variant}.png`);
    }
  }

  const failures = [];
  for (const state of yearRevealCases) {
    const expectedChoice = state.yearAnswer === null ? "No answer locked." : `Your answer: ${state.yearAnswer}.`;
    if (state.readout !== "2011" || state.label !== "Correct year" || state.yourAnswer !== expectedChoice) {
      failures.push(
        `year ${state.width} ${state.scenario}: correct year and original choice are not clearly displayed`,
      );
    }
    if (state.slider || state.lock || state.overflow || !state.explanation?.includes("2011")) {
      failures.push(`year ${state.width} ${state.scenario}: reveal controls, width, or explanation failed`);
    }
  }
  if (orderBefore.cards.length !== 4) failures.push("missing order cards");
  if (orderBefore.extraMarks > 0) failures.push("order cards still print a second index");
  if (orderBefore.overflow) failures.push("order answering overflows");
  for (const card of orderBefore.cards) {
    if (card.h !== 132) failures.push(`${card.text} height ${card.h}`);
    if (card.artW < 70 || card.artH < 70) failures.push(`${card.text} art ${card.artW}x${card.artH}`);
    if (card.fontSize < 13 || card.fontSize > 16) failures.push(`${card.text} font ${card.fontSize}`);
    if (card.nameOverlapsArt) failures.push(`${card.text} name overlaps art`);
    if (card.context && card.contextTop < card.nameBottom) failures.push(`${card.text} context overlaps name`);
    if (!card.font.toLowerCase().includes("geist")) failures.push(`${card.text} font ${card.font}`);
  }
  if (
    orderAfterPick.some(
      (card, index) =>
        card.x !== orderBefore.cards[index].x ||
        card.y !== orderBefore.cards[index].y ||
        card.w !== orderBefore.cards[index].w ||
        card.h !== orderBefore.cards[index].h,
    )
  ) {
    failures.push("order cards jumped after pick");
  }
  if (
    JSON.stringify(orderReveal.rows.map((row) => row.name)) !== JSON.stringify(["Muerta", "Ringmaster", "Kez", "Largo"])
  ) {
    failures.push(`order reveal names ${orderReveal.rows.map((row) => row.name).join(",")}`);
  }
  if (orderReveal.rows.some((row) => row.clipped || row.contextUnderIndex || row.fontSize < 13)) {
    failures.push("order reveal names are clipped or stacked under the index");
  }
  if (orderReveal.yours.some((name) => name.includes("…") || name.endsWith("..."))) {
    failures.push(`order yours names clipped ${orderReveal.yours.join(",")}`);
  }
  if (orderReveal.panelVisible === false) failures.push("order reveal result bar is clipped");
  if (yearBefore.min !== "2009" || yearBefore.max !== yearBefore.currentYear || yearBefore.ticks !== 0) {
    failures.push(`year slider ${yearBefore.min}-${yearBefore.max} ticks ${yearBefore.ticks}`);
  }
  if (yearBefore.answers !== 0 || !yearBefore.helper || !yearBefore.lock || yearBefore.lockDisabled) {
    failures.push("year slider still uses A-D answers or a Lock year button");
  }
  if (yearBefore.height < 186) failures.push(`year board short ${yearBefore.height}`);
  if (yearAfterSlide.locked === "true" || yearAfterSlide.lockLabel?.toLowerCase() !== "lock") {
    failures.push(`year slider locked on release (${yearAfterSlide.locked}, ${yearAfterSlide.lockLabel})`);
  }
  if (
    yearAfterPick.locked !== "true" ||
    yearAfterPick.readout !== "2011" ||
    yearAfterPick.value !== "2011" ||
    yearAfterPick.lockLabel?.toLowerCase() !== "locked" ||
    !yearAfterPick.lockDisabled
  ) {
    failures.push(
      `year pick ${yearAfterPick.readout} locked ${yearAfterPick.locked} button ${yearAfterPick.lockLabel}`,
    );
  }
  if (yearAfterPick.height !== yearBefore.height) failures.push("year board jumped after pick");
  if (
    yearAfterSlide.lockAccessibleName?.toLowerCase() !== "lock" ||
    yearAfterPick.lockAccessibleName?.toLowerCase() !== "locked"
  ) {
    failures.push(
      `year action accessible names: ${yearAfterSlide.lockAccessibleName}, ${yearAfterPick.lockAccessibleName}`,
    );
  }
  if (yearReveal.correctYear !== "2011" || yearReveal.readout !== "2011" || !yearReveal.panelVisible) {
    failures.push("year reveal did not keep 2011");
  }
  if (winnerAnswering.strip || winnerAnswering.leak) failures.push("winner card leaked while answering");
  if (!winnerReveal.strip) failures.push("winner card is missing from the result panel");
  if (!winnerReveal.src.includes("winner-team-liquid") || !winnerReveal.alt.includes("Team Liquid")) {
    failures.push("winner card did not name the winning team");
  }
  if (
    winnerReveal.w !== artBefore.w ||
    winnerReveal.h !== artBefore.h ||
    winnerReveal.x !== artBefore.x ||
    winnerReveal.y !== artBefore.y
  ) {
    failures.push("question art moved when the winner card appeared");
  }
  if (winnerReveal.w !== 248 || winnerReveal.h !== 148)
    failures.push(`tournament art ${winnerReveal.w}x${winnerReveal.h}`);
  if (winnerMobile.overflow) failures.push("mobile winner-card overflow");

  console.log(
    JSON.stringify(
      {
        orderBefore,
        orderAfterPick,
        orderReveal,
        yearBefore,
        yearAfterSlide,
        yearAfterPick,
        yearReveal,
        yearRevealCases,
        winnerAnswering,
        artBefore,
        winnerReveal,
        winnerMobile,
        failures,
      },
      null,
      2,
    ),
  );
  if (failures.length) process.exitCode = 1;
} finally {
  await browser.close();
}
