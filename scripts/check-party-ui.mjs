#!/usr/bin/env node

import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import {
  PRIVATE_ROOM_NAME_NOTICE_MS,
  PRIVATE_ROOM_PLAYER_MAX,
  PRIVATE_ROOM_POLL_MS,
} from "../src/lib/private-rooms.mjs";
import { firstPartyRequests } from "./lib/first-party-requests.mjs";
import { assertStays, click, openPlaywrightBrowser } from "./lib/playwright-browser.mjs";

const appUrl = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const json = { "Content-Type": "application/json", Origin: new URL(appUrl).origin };
const ENDED = "This party has ended.";
const VIEWPORTS = [
  { name: "1080p", width: 1920, height: 1080 },
  { name: "desktop", width: 1400, height: 900 },
  { name: "laptop", width: 1280, height: 720 },
  { name: "small", width: 1024, height: 700 },
  { name: "narrow", width: 900, height: 720 },
  { name: "short", width: 1280, height: 640 },
];

async function post(path, body) {
  const response = await fetch(`${appUrl}${path}`, { method: "POST", headers: json, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json().catch(() => null) };
}

const settle = (page) =>
  page.evaluate(
    "document.fonts.ready.then(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))",
  );

async function fillTestId(page, testid, value) {
  await page.page.locator(`[data-testid="${testid}"]`).first().fill(value);
}

async function clickTestId(page, testid) {
  await click(page, `[data-testid="${testid}"]`);
}

async function commitName(page, value) {
  const input = page.page.locator('[data-testid="private-room-name"]').first();
  await input.click();
  await input.fill(value);
  await clickTestId(page, "private-room-code");
  await page.waitFor(`document.activeElement !== document.querySelector('[data-testid="private-room-name"]')`, 5_000);
}

const MEASURE_STAGES = `(() =>
  [...document.querySelectorAll('[data-testid^="format-preview-stage-"]')].map((stage) => {
    const box = stage.getBoundingClientRect();
    return { id: stage.getAttribute("data-testid"), w: Math.round(box.width), h: Math.round(box.height) };
  })
)()`;

const ENDED_STATE = `(() => {
  const setup = document.querySelector('[data-testid="private-room-setup"]');
  const notice = document.querySelector('[data-testid="private-room-error"]');
  const doors = document.querySelector('[data-testid="private-room-choose-create"]')?.getBoundingClientRect();
  return {
    path: setup?.dataset.path ?? null,
    notice: notice?.textContent?.trim() ?? null,
    doors: doors ? [Math.round(doors.x), Math.round(doors.y), Math.round(doors.width), Math.round(doors.height)] : null,
    url: location.pathname + location.search,
    phase: document.querySelector("main")?.dataset.phase ?? null,
  };
})()`;

const browser = await openPlaywrightBrowser({ viewport: { width: 1400, height: 1600 } });

async function checkPreviewsAndActivePlay() {
  const requests = firstPartyRequests(appUrl);
  const { page } = await browser.newPage({ viewport: { width: 1400, height: 1800 }, isolated: true });
  page.cdp.on("Network.requestWillBeSent", (params) =>
    requests.onEvent({ method: "Network.requestWillBeSent", params }),
  );
  try {
    await page.goto(`${appUrl}/profile?recordsPreview=short`);
    await page.waitFor(
      `(() => { const stage = document.querySelector('[data-testid^="format-preview-stage-"]'); return Boolean(stage) && stage.getBoundingClientRect().height > 0; })()`,
    );
    await settle(page);
    const profileStages = await page.evaluate(MEASURE_STAGES);
    const profileHeight = profileStages[0]?.h;
    const profileWidth = profileStages[0]?.w;
    if (!profileHeight) throw new Error("Profile has no format preview stages.");

    await page.goto(appUrl);
    await page.waitFor(`document.querySelector("main")?.dataset.clientReady === "true"`);
    await page.waitFor(`Boolean(document.querySelector('[data-testid="private-room-open"]'))`);
    const box = await page.evaluate(`(() => {
      const play = document.querySelector('[data-testid="daily-start"]');
      const party = document.querySelector('[data-testid="private-room-open"]');
      if (!play || !party) return null;
      return {
        w: party.getBoundingClientRect().width,
        h: Math.round(party.getBoundingClientRect().height),
        playH: Math.round(play.getBoundingClientRect().height),
        playTransform: getComputedStyle(play).textTransform,
        partyTransform: getComputedStyle(party).textTransform,
      };
    })()`);
    if (!box || box.w < 2) throw new Error("Party is not clickable.");
    if (box.playTransform !== "uppercase" || box.partyTransform !== "uppercase") {
      throw new Error(`The daily or Party is not uppercase (${JSON.stringify(box)}).`);
    }
    if (box.h >= box.playH) {
      throw new Error(`Party should be a small Valve button, not the main plaque (${JSON.stringify(box)}).`);
    }
    await clickTestId(page, "private-room-open");
    await page.waitFor(`Boolean(document.querySelector('[data-testid="private-room-choose-create"]'))`);
    if (await page.evaluate(`document.querySelectorAll('[data-testid^="format-preview-stage-"]').length`)) {
      throw new Error("Party doors showed game modes.");
    }
    await clickTestId(page, "private-room-choose-create");
    await page.waitFor(`document.querySelector('[data-testid="private-room-setup"]')?.dataset.path === "create"`);
    const partyPath = await page.evaluate(`location.pathname + location.search`);
    if (partyPath !== "/party") throw new Error(`Party setup is on ${partyPath}, expected /party.`);

    const createWidth = await page.evaluate(`(() => {
      const button = document.querySelector('[data-testid="private-room-create"]');
      const faces = [...(button?.querySelectorAll("span") ?? [])];
      return {
        faces: faces.length,
        button: button ? Math.round(button.getBoundingClientRect().width) : 0,
        maxFace: faces.reduce((width, face) => Math.max(width, face.getBoundingClientRect().width), 0),
      };
    })()`);
    if (createWidth.faces < 2 || createWidth.button + 1 < Math.round(createWidth.maxFace)) {
      throw new Error(`Create button width jumps (${JSON.stringify(createWidth)}).`);
    }
    await settle(page);
    const partyStages = await page.evaluate(MEASURE_STAGES);
    if (!partyStages.length) throw new Error("Party setup rendered no format preview stages.");
    const mismatched = partyStages.filter(
      (stage) => Math.abs(stage.h - profileHeight) > 2 || Math.abs(stage.w - profileWidth) > 8,
    );
    if (mismatched.length) {
      throw new Error(
        mismatched
          .map(
            (stage) => `${stage.id} is ${stage.w}x${stage.h}; profile previews are ${profileWidth}x${profileHeight}.`,
          )
          .join("\n"),
      );
    }

    const controls = await page.evaluate(`(() => ({
      join: Boolean(document.querySelector('[data-testid="private-room-join"]')),
      create: Boolean(document.querySelector('[data-testid="private-room-create"]')),
      code: Boolean(document.querySelector('[data-testid="private-room-join-code"]')),
      selected: document.querySelectorAll('[data-on="true"]').length,
    }))()`);
    if (!controls.create || !controls.code || controls.join) {
      throw new Error("Create party must show games and Create, not Join.");
    }

    const cardBefore = await page.evaluate(
      `Math.round(document.querySelector('[data-testid="format-preview-stage-trivia"]').closest("button").getBoundingClientRect().height)`,
    );
    await page.page.locator('[data-testid="format-preview-stage-trivia"]').locator("..").click();
    await page.waitFor(
      `document.querySelector('[data-testid="format-preview-stage-trivia"]')?.closest("button")?.getAttribute("data-on") === "false"`,
      5_000,
    );
    const cardAfter = await page.evaluate(
      `Math.round(document.querySelector('[data-testid="format-preview-stage-trivia"]').closest("button").getBoundingClientRect().height)`,
    );
    if (cardAfter !== cardBefore) {
      throw new Error(`Selecting a game shifted the card from ${cardBefore}px to ${cardAfter}px.`);
    }

    await clickTestId(page, "private-room-create");
    await page.waitFor(
      `Boolean(document.querySelector('[data-testid="private-room-error"]')?.textContent?.trim())`,
      5_000,
    );
    const emptyEnter = await page.evaluate(`(() => {
      const input = document.querySelector('[data-testid="private-room-join-code"]');
      const error = document.querySelector('[data-testid="private-room-error"]');
      if (!input || !error) return { ok: false };
      const inputBox = input.getBoundingClientRect();
      const errorBox = error.getBoundingClientRect();
      return {
        ok:
          document.activeElement === input &&
          input.getAttribute("data-invalid") === "true" &&
          errorBox.top + 1 >= inputBox.bottom &&
          /type a party code/i.test(error.textContent ?? ""),
        error: error.textContent,
      };
    })()`);
    if (!emptyEnter.ok)
      throw new Error(`Empty Enter did not highlight the code field (${JSON.stringify(emptyEnter)}).`);

    await page.evaluate(`for (const card of document.querySelectorAll('[data-on="true"]')) card.click()`);
    await page.waitFor(`document.querySelectorAll('[data-on="true"]').length === 0`, 5_000);
    await page.evaluate(
      `document.querySelector('[data-testid="format-preview-stage-trivia"]')?.closest("button")?.click()`,
    );
    const partyCode = `H${Date.now().toString(36).slice(-5).toUpperCase()}`;
    await fillTestId(page, "private-room-join-code", partyCode);
    await clickTestId(page, "private-room-create");
    await page.waitFor(`Boolean(document.querySelector('[data-testid="private-room-wait"]'))`);
    const autoName = await page.evaluate(`(() => ({
      name: document.querySelector('[data-testid="private-room-name"]')?.value ?? "",
      pen: Boolean(document.querySelector('[data-testid="private-room-name-pen"]')),
      penCursor: document.querySelector('[data-testid="private-room-name-pen"]')
        ? getComputedStyle(document.querySelector('[data-testid="private-room-name-pen"]')).cursor
        : "",
      path: location.pathname + location.search,
      firstSelf: document.querySelector('[data-testid="private-room-players"] li')?.getAttribute("data-self") === "true",
      firstEditable: Boolean(document.querySelector('[data-testid="private-room-players"] li [data-testid="private-room-name"]')),
    }))()`);
    if (!autoName.name.trim() || !autoName.pen || autoName.penCursor !== "pointer") {
      throw new Error(`Wait name is blank or missing a pen cue (${JSON.stringify(autoName)}).`);
    }
    if (autoName.path !== `/play?room=${partyCode}`) {
      throw new Error(`Entering opened ${autoName.path}, expected /play?room=${partyCode}.`);
    }
    if (!autoName.firstSelf || !autoName.firstEditable) {
      throw new Error(`Your name is not the first editable player row (${JSON.stringify(autoName)}).`);
    }

    await clickTestId(page, "private-room-start");
    await page.waitFor(`Boolean(document.querySelector('[data-testid="private-room-countdown"]'))`, 5_000);
    if (await page.evaluate(`Boolean(document.querySelector('[data-testid="round-entry-wait"]'))`)) {
      throw new Error("Private Start opened the public wait-for-next-question screen.");
    }
    await page.waitFor(`Boolean(document.querySelector('[data-testid="private-room-ranking"]'))`, 8_000);
    const afterStart = await page.evaluate(`({
      entryWait: Boolean(document.querySelector('[data-testid="round-entry-wait"]')),
      ranking: Boolean(document.querySelector('[data-testid="private-room-ranking"]')),
      rematch: Boolean(document.querySelector('[data-testid="private-room-rematch"], [data-testid="private-room-rematch-slot"]')),
      names: [...document.querySelectorAll('[data-testid="private-room-ranking"] strong')].map((node) => node.textContent?.trim() ?? ""),
    })`);
    if (afterStart.entryWait || !afterStart.ranking || afterStart.names.some((name) => !name) || afterStart.rematch) {
      throw new Error(`Unexpected active party play state (${JSON.stringify(afterStart)}).`);
    }
    const dock = await page.evaluate(`(() => {
      const chat = document.querySelector('[data-testid="private-room-chat"]');
      const toggle = document.querySelector('[data-testid="private-room-chat-toggle"]');
      if (!chat || !toggle) return { ok: false };
      return { ok: toggle.getBoundingClientRect().top + 1 >= chat.getBoundingClientRect().bottom };
    })()`);
    if (!dock.ok) throw new Error("Play chat toggle is not under the chat box.");

    const answerLocator = page.page
      .locator(
        '[data-testid="arcade-answer"]:not([disabled]), [data-testid="hero-picker-hero"], [data-testid="shopkeeper-store-item"], [data-testid="value-order-card"]',
      )
      .first();
    if (await answerLocator.count()) await answerLocator.click();
    await page.waitFor(`document.querySelector("main")?.dataset.phase === "reveal"`, 20_000);
    const scored = await page.evaluate(`(() => {
      const names = document.querySelectorAll('[data-testid="private-room-ranking"] strong');
      const scores = document.querySelectorAll('[data-testid="private-room-ranking"] em');
      return names.length > 0 && names.length === scores.length;
    })()`);
    if (!scored) throw new Error("Private ranking has no scores after a round.");

    const requestCount = requests.assert("party previews");
    console.log(
      `Validated ${partyStages.length} party previews (${profileWidth}x${profileHeight}), active play dock, and ${requestCount} first-party requests.`,
    );
  } finally {
    await page.close();
  }
}

async function checkLobbyNamesChatAndHandoff() {
  const { page } = await browser.newPage({ viewport: { width: 1400, height: 1600 }, isolated: true });
  try {
    await page.goto(`${appUrl}/party`);
    await page.waitFor(`document.querySelector("main")?.dataset.clientReady === "true"`);
    await page.waitFor(`Boolean(document.querySelector('[data-testid="private-room-setup"]'))`);
    await settle(page);

    const choose = await page.evaluate(`(() => {
      const create = document.querySelector('[data-testid="private-room-choose-create"]');
      const join = document.querySelector('[data-testid="private-room-choose-join"]');
      const setup = document.querySelector('[data-testid="private-room-setup"]');
      if (!create || !join || !setup) return null;
      const cs = getComputedStyle(create), js = getComputedStyle(join);
      return {
        path: setup.getAttribute("data-path"),
        games: document.querySelectorAll('[data-testid^="format-preview-stage-"]').length,
        code: Boolean(document.querySelector('[data-testid="private-room-join-code"]')),
        create: { transform: cs.textTransform, size: cs.fontSize, family: cs.fontFamily, weight: cs.fontWeight, height: Math.round(create.getBoundingClientRect().height) },
        join: { transform: js.textTransform, size: js.fontSize, family: js.fontFamily, weight: js.fontWeight, height: Math.round(join.getBoundingClientRect().height) },
      };
    })()`);
    if (!choose || choose.path !== "choose" || choose.games || choose.code) {
      throw new Error(`Party opened on a form, not two doors (${JSON.stringify(choose)}).`);
    }
    if (
      choose.create.transform !== "uppercase" ||
      choose.join.transform !== "uppercase" ||
      choose.create.size !== choose.join.size ||
      choose.create.family !== choose.join.family ||
      choose.create.weight !== choose.join.weight ||
      choose.create.height !== choose.join.height
    ) {
      throw new Error(`Create and Join doors do not match (${JSON.stringify(choose)}).`);
    }

    const partyCode = `L${Date.now().toString(36).slice(-5).toUpperCase()}`;
    await clickTestId(page, "private-room-choose-join");
    await page.waitFor(`document.querySelector('[data-testid="private-room-setup"]')?.dataset.path === "join"`);
    if (await page.evaluate(`document.querySelectorAll('[data-testid^="format-preview-stage-"]').length`)) {
      throw new Error("Join party showed game modes.");
    }
    const codeLabel = await page.evaluate(
      `document.querySelector('[data-testid="private-room-code-label"]')?.textContent?.trim() ?? ""`,
    );
    if (codeLabel !== "Party code") throw new Error(`Party code has no label (${JSON.stringify(codeLabel)}).`);

    await page.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 400,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
    await fillTestId(page, "private-room-join-code", "NOPE99");
    await clickTestId(page, "private-room-join");
    await page.waitFor(
      `Boolean(document.querySelector('[data-testid="private-room-error"]')?.textContent?.trim()) || Boolean(document.querySelector('[data-testid="private-room-wait"]'))`,
    );
    const missingJoin = await page.evaluate(`(() => ({
      setup: Boolean(document.querySelector('[data-testid="private-room-setup"]')),
      wait: Boolean(document.querySelector('[data-testid="private-room-wait"]')),
      error: document.querySelector('[data-testid="private-room-error"]')?.textContent?.trim() ?? "",
      canRetry: document.querySelector('[data-testid="private-room-join"]')?.disabled === false,
    }))()`);
    if (
      !missingJoin.setup ||
      missingJoin.wait ||
      missingJoin.error !== "No party with that code." ||
      !missingJoin.canRetry
    ) {
      throw new Error(`Join of missing code failed unexpectedly (${JSON.stringify(missingJoin)}).`);
    }
    await page.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });

    await clickTestId(page, "private-room-leave");
    await page.waitFor(`document.querySelector('[data-testid="private-room-setup"]')?.dataset.path === "choose"`);
    await clickTestId(page, "private-room-choose-create");
    await page.waitFor(`document.querySelector('[data-testid="private-room-setup"]')?.dataset.path === "create"`);
    await fillTestId(page, "private-room-join-code", partyCode);
    const labelWhileTyped = await page.evaluate(
      `document.querySelector('[data-testid="private-room-code-label"]')?.textContent?.trim() ?? ""`,
    );
    if (labelWhileTyped !== "Choose a party code") throw new Error("Party code label vanished after typing.");

    await page.evaluate(
      `for (const node of document.querySelectorAll('[data-testid="private-room-setup"] [data-on="true"]')) node.click()`,
    );
    await page.waitFor(
      `document.querySelectorAll('[data-testid="private-room-setup"] [data-on="true"]').length === 0`,
      5_000,
    );
    await clickTestId(page, "private-room-create");
    await page.waitFor(
      `document.querySelector('[data-testid="private-room-error"]')?.textContent?.trim() === "Pick at least one round type."`,
      5_000,
    );
    await page.evaluate(`document.querySelector('[data-testid="private-room-setup"] [data-on="false"]')?.click()`);
    await page.waitFor(`!(document.querySelector('[data-testid="private-room-error"]')?.textContent?.trim())`, 5_000);
    await clickTestId(page, "private-room-create");
    await page.waitFor(`Boolean(document.querySelector('[data-testid="private-room-wait"]'))`);

    const pollRequests = [];
    page.cdp.on("Network.requestWillBeSent", (params) => {
      if (new URL(params.request.url).pathname === "/api/private-rooms") pollRequests.push(Date.now());
    });
    const windowStart = Date.now();
    for (let n = 0; n < 40; n += 1) {
      await page.evaluate(`(() => {
        const input = document.querySelector('[data-testid="game-volume"]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(n % 2 ? "30" : "70")});
        input.dispatchEvent(new Event("input", { bubbles: true }));
      })()`);
      await pause(100);
    }
    const windowMs = Date.now() - windowStart;
    if ((await page.evaluate(`document.querySelector('[data-testid="game-volume"]')?.value`)) !== "30") {
      throw new Error("Volume slider did not update during poll stability check.");
    }
    const polls = pollRequests.filter((at) => at >= windowStart).length;
    const allowedPolls = Math.ceil(windowMs / PRIVATE_ROOM_POLL_MS) + 1;
    if (polls < Math.floor(windowMs / PRIVATE_ROOM_POLL_MS) - 1 || polls > allowedPolls) {
      throw new Error(`Unexpected party poll count: ${polls} requests in ${windowMs} ms (allowed <= ${allowedPolls}).`);
    }

    const seed = await page.evaluate(`document.querySelector('[data-testid="private-room-name"]')?.value ?? ""`);
    if (!seed.trim()) throw new Error("Wait lobby did not show an auto name.");
    for (const draft of ["", "Alex", "A"]) {
      await fillTestId(page, "private-room-name", draft);
      await assertStays(
        page,
        `document.querySelector('[data-testid="private-room-name"]')?.value === ${JSON.stringify(draft)}`,
        1_200,
        `Draft name ${JSON.stringify(draft)} was overwritten during poll.`,
      );
    }
    await commitName(page, "Alex");

    const scoreOnWait = await page.evaluate(
      `[...document.querySelectorAll('[data-testid="private-room-players"] em')].map((node) => node.textContent)`,
    );
    if (scoreOnWait.includes("0")) throw new Error("Wait lobby shows a 0 score before the party starts.");

    const copyBtn = page.page.locator("button", { hasText: /copy link/i }).first();
    const beforeCopyWidth = Math.round((await copyBtn.boundingBox()).width);
    await copyBtn.click();
    await page.waitFor(`Boolean(document.querySelector('[data-testid="private-room-copied"]'))`, 5_000);
    const afterCopyWidth = Math.round((await copyBtn.boundingBox()).width);
    if (afterCopyWidth !== beforeCopyWidth) {
      throw new Error(`Copy link changed width from ${beforeCopyWidth} to ${afterCopyWidth}.`);
    }

    const chatLook = await page.evaluate(`(() => {
      const button = document.querySelector('[data-testid="private-room-chat-toggle"]');
      if (!button) return null;
      return {
        border: Number.parseFloat(getComputedStyle(button).borderTopWidth),
        width: Math.round(button.getBoundingClientRect().width),
        parent: Math.round(button.parentElement?.getBoundingClientRect().width ?? 0),
        icon: Boolean(button.querySelector('[data-testid="private-room-chat-icon"], svg')),
        label: button.querySelector('[data-show="true"]')?.textContent?.trim() ?? "",
      };
    })()`);
    if (
      !chatLook?.icon ||
      !chatLook.label ||
      chatLook.border < 1 ||
      (chatLook.parent > 0 && chatLook.width >= chatLook.parent - 4)
    ) {
      throw new Error(`Hide chat button look drifted (${JSON.stringify(chatLook)}).`);
    }
    await clickTestId(page, "private-room-chat-toggle");
    await page.waitFor(`!document.querySelector('[data-testid="private-room-chat"]')`, 5_000);
    const afterHideWidth = await page.evaluate(
      `Math.round(document.querySelector('[data-testid="private-room-chat-toggle"]')?.getBoundingClientRect().width ?? 0)`,
    );
    if (afterHideWidth !== chatLook.width) {
      throw new Error(`Hide chat changed width from ${chatLook.width} to ${afterHideWidth}.`);
    }
    await clickTestId(page, "private-room-chat-toggle");
    await page.waitFor(`Boolean(document.querySelector('[data-testid="private-room-chat"]'))`, 5_000);

    const joinApiGuest = async (playerId, name = "") => {
      const { status, body } = await post("/api/private-rooms", {
        action: "join",
        code: partyCode,
        playerId,
        ...(name ? { name } : {}),
      });
      if (status !== 200) throw new Error(body?.error ?? "Guest join failed.");
      return body.privateRoom?.players ?? [];
    };
    const guestA = randomUUID();
    await joinApiGuest(guestA);
    await joinApiGuest(randomUUID());
    await page.waitFor(`document.querySelectorAll('[data-testid="private-room-players"] li').length === 3`, 8_000);
    const roster = await page.evaluate(
      `[...document.querySelectorAll('[data-testid="private-room-players"] li')].map((row) => row.querySelector("input")?.value || row.querySelector("strong")?.textContent || "")`,
    );
    if (new Set(roster.map((n) => n.toLowerCase())).size !== 3 || roster.some((n) => !n.trim())) {
      throw new Error(`Invalid lobby roster (${roster.join(", ")}).`);
    }

    await joinApiGuest(guestA, "Alex");
    await assertStays(
      page,
      `[...document.querySelectorAll('[data-testid="private-room-players"] li')].map((row) => (row.querySelector("input")?.value || row.querySelector("strong")?.textContent || "").toLowerCase()).filter((n) => n === "alex").length === 1`,
      1_500,
      "Guest stole the host nickname.",
    );
    const otherSession = await joinApiGuest(randomUUID());
    if (!otherSession.some((player) => player.name === "Alex")) {
      throw new Error(`Other session still has the old nick (${otherSession.map((p) => p.name).join(", ")}).`);
    }

    await fillTestId(page, "private-room-chat-input", "glhf");
    await clickTestId(page, "private-room-chat-send");
    await page.waitFor(
      `(document.querySelector('[data-testid="private-room-chat"]')?.textContent ?? "").includes("glhf")`,
      5_000,
    );
    const chatPost = await post("/api/private-rooms/messages", {
      code: partyCode,
      playerId: guestA,
      name: "Puppey",
      text: "from-api",
    });
    if (chatPost.status !== 200) throw new Error("Guest chat POST failed.");
    await page.waitFor(
      `(document.querySelector('[data-testid="private-room-chat"]')?.textContent ?? "").includes("from-api")`,
      5_000,
    );

    const guestNick = roster.find((name) => name && name.toLowerCase() !== "alex");
    const layoutBefore = await page.evaluate(`(() => {
      const input = document.querySelector('[data-testid="private-room-name"]');
      const pen = document.querySelector('[data-testid="private-room-name-pen"]');
      const row = input?.closest("li");
      return { value: input.value, nameY: Math.round(input.getBoundingClientRect().y), penY: Math.round(pen.getBoundingClientRect().y), rowH: Math.round(row.getBoundingClientRect().height) };
    })()`);
    await commitName(page, guestNick);
    await page.waitFor(
      `document.querySelector('[data-testid="private-room-name-error"]')?.textContent?.trim() === "That name is taken."`,
      5_000,
    );
    const taken = await page.evaluate(`(() => {
      const input = document.querySelector('[data-testid="private-room-name"]');
      const pen = document.querySelector('[data-testid="private-room-name-pen"]');
      const row = input?.closest("li");
      return {
        value: input?.value ?? "",
        underStart: document.querySelector('[data-testid="private-room-error"]')?.textContent?.trim() ?? "",
        invalid: input?.getAttribute("data-invalid") === "true" || input?.getAttribute("aria-invalid") === "true",
        nameY: Math.round(input.getBoundingClientRect().y),
        penY: Math.round(pen.getBoundingClientRect().y),
        rowH: Math.round(row.getBoundingClientRect().height),
      };
    })()`);
    if (
      taken.underStart === "That name is taken." ||
      taken.invalid ||
      taken.value !== layoutBefore.value ||
      taken.nameY !== layoutBefore.nameY ||
      taken.penY !== layoutBefore.penY ||
      taken.rowH !== layoutBefore.rowH
    ) {
      throw new Error(`Name-taken error shifted or stuck (${JSON.stringify({ layoutBefore, taken })}).`);
    }
    await page.waitFor(
      `!document.querySelector('[data-testid="private-room-name-error"]')`,
      PRIVATE_ROOM_NAME_NOTICE_MS + 2_000,
    );

    await commitName(page, "Alex");
    await clickTestId(page, "private-room-start");
    await page.waitFor(`Boolean(document.querySelector('[data-testid="private-room-countdown"]'))`, 5_000);
    const startDuringCount = await page.evaluate(`(() => {
      const start = document.querySelector('[data-testid="private-room-start"]');
      const countNode = document.querySelector('[data-testid="private-room-countdown"]');
      return {
        count: countNode?.textContent?.trim() ?? "",
        startLabel: start?.textContent?.trim() ?? "",
        startDisabled: start?.disabled === true,
        countInsideStart: Boolean(start?.querySelector('[data-testid="private-room-countdown"]')),
        countBox: countNode ? getComputedStyle(countNode).borderWidth : "",
        startingLabel: [...document.querySelectorAll("button")].some((node) => /starting/i.test(node.textContent ?? "")),
      };
    })()`);
    if (
      !["3", "2", "1"].includes(startDuringCount.count) ||
      startDuringCount.startLabel !== "Start" ||
      !startDuringCount.startDisabled ||
      startDuringCount.countInsideStart ||
      (startDuringCount.countBox && startDuringCount.countBox !== "0px") ||
      startDuringCount.startingLabel
    ) {
      throw new Error(`Start countdown UI drifted (${JSON.stringify(startDuringCount)}).`);
    }

    await clickTestId(page, "private-room-leave");
    await page.waitFor(`Boolean(document.querySelector('[data-testid="private-room-open"]'))`);
    await clickTestId(page, "private-room-open");
    await page.waitFor(`Boolean(document.querySelector('[data-testid="private-room-setup"]'))`);
    if (await page.evaluate(`Boolean(document.querySelector('[data-testid="private-room-wait"]'))`)) {
      throw new Error("Leave then Play with friends reopened the old party.");
    }

    await clickTestId(page, "private-room-choose-create");
    await page.waitFor(`document.querySelector('[data-testid="private-room-setup"]')?.dataset.path === "create"`);
    await fillTestId(page, "private-room-join-code", partyCode);
    await clickTestId(page, "private-room-create");
    await page.waitFor(
      `document.querySelector('[data-testid="private-room-error"]')?.textContent?.trim() === "That code is taken."`,
      5_000,
    );
    const peekOnce = await fetch(`${appUrl}/api/private-rooms?code=${encodeURIComponent(partyCode)}&peek=1`);
    const peekBody = await peekOnce.json();
    if (!peekOnce.ok || peekBody.exists !== true || "privateRoom" in peekBody) {
      throw new Error(`Peeking at a party returned unexpected payload (${JSON.stringify(peekBody)}).`);
    }

    await clickTestId(page, "private-room-leave");
    await page.waitFor(`document.querySelector('[data-testid="private-room-setup"]')?.dataset.path === "choose"`);
    await clickTestId(page, "private-room-choose-join");
    await page.waitFor(`document.querySelector('[data-testid="private-room-setup"]')?.dataset.path === "join"`);
    await fillTestId(page, "private-room-join-code", partyCode);
    await clickTestId(page, "private-room-join");
    await page.waitFor(`Boolean(document.querySelector('[data-testid="private-room-wait"]'))`);
    const hostPass = await page.evaluate(`(() => {
      const host = document.querySelector('[data-testid="private-room-players"] li[data-host="true"]');
      return {
        host: Boolean(host),
        self: host?.getAttribute("data-self") === "true",
        label: host?.querySelector("span")?.textContent?.trim() ?? "",
      };
    })()`);
    if (!hostPass.host || hostPass.self || hostPass.label !== "Host") {
      throw new Error(`Host did not pass to the next player (${JSON.stringify(hostPass)}).`);
    }
    console.log(`Validated party lobby names, uniqueness, chat, countdown, and host handoff for ${partyCode}.`);
  } finally {
    await page.close();
  }
}

async function checkCrossProfileNickSync() {
  const { page: host } = await browser.newPage({ viewport: { width: 1400, height: 1200 }, isolated: true });
  const { page: guest } = await browser.newPage({ viewport: { width: 1400, height: 1200 }, isolated: true });
  const partyCode = `N${Date.now().toString(36).slice(-5).toUpperCase()}`;
  try {
    await host.goto(`${appUrl}/party`);
    await host.waitFor(`document.querySelector("main")?.dataset.clientReady === "true"`);
    await clickTestId(host, "private-room-choose-create");
    await fillTestId(host, "private-room-join-code", partyCode);
    await clickTestId(host, "private-room-create");
    await host.waitFor(`Boolean(document.querySelector('[data-testid="private-room-wait"]'))`);
    await commitName(host, "Alex");

    await guest.goto(`${appUrl}/party`);
    await guest.waitFor(`document.querySelector("main")?.dataset.clientReady === "true"`);
    await clickTestId(guest, "private-room-choose-join");
    await fillTestId(guest, "private-room-join-code", partyCode);
    await clickTestId(guest, "private-room-join");
    await guest.waitFor(`Boolean(document.querySelector('[data-testid="private-room-wait"]'))`);
    await guest.waitFor(
      `[...document.querySelectorAll('[data-testid="private-room-players"] strong')].some((node) => node.textContent === "Alex")`,
      5_000,
    );
    await commitName(host, "Loda");
    await guest.waitFor(
      `[...document.querySelectorAll('[data-testid="private-room-players"] strong')].some((node) => node.textContent === "Loda")`,
      5_000,
    );
    console.log(`Validated nick sync across two isolated browser profiles for ${partyCode}.`);
  } finally {
    await host.close();
    await guest.close();
  }
}

async function checkPartyCrowd() {
  const { page } = await browser.newPage({ viewport: { width: 1920, height: 1080 }, isolated: true });
  try {
    await page.goto(`${appUrl}/party`);
    await page.waitFor(`document.querySelector("main")?.dataset.clientReady === "true"`);
    await page.waitFor(`Boolean(document.querySelector('[data-testid="private-room-choose-create"]'))`);

    async function setViewport(viewport) {
      await page.setViewport(viewport.width, viewport.height);
      await page.waitFor(`window.innerWidth === ${viewport.width} && window.innerHeight === ${viewport.height}`, 5_000);
      await settle(page);
    }

    async function measureCreate(viewport) {
      await setViewport(viewport);
      const layout = await page.evaluate(`(() => {
        const setup = document.querySelector('[data-testid="private-room-setup"]');
        const create = document.querySelector('[data-testid="private-room-create"]');
        const games = document.querySelector('[role="group"][aria-labelledby="party-round-types"]');
        const main = document.querySelector("main");
        if (!setup || !create || !games || !main) return { missing: true };
        const createBox = create.getBoundingClientRect();
        const belowFold = createBox.bottom > window.innerHeight + 4;
        const scrollRoot =
          setup.scrollHeight > setup.clientHeight + 8 ? setup : main.scrollHeight > main.clientHeight + 8 ? main : document.scrollingElement;
        const canScroll = Boolean(
          (scrollRoot && scrollRoot.scrollHeight > scrollRoot.clientHeight + 8) ||
            document.documentElement.scrollHeight > window.innerHeight + 8,
        );
        if (belowFold && canScroll) create.scrollIntoView({ block: "end" });
        const after = create.getBoundingClientRect();
        return { missing: false, belowFold, canScroll, createInView: after.top >= 0 && after.bottom <= window.innerHeight + 4 };
      })()`);
      if (layout.missing || (layout.belowFold && !layout.canScroll) || !layout.createInView) {
        throw new Error(`create @ ${viewport.name}: Create button unreachable (${JSON.stringify(layout)}).`);
      }
    }

    const partyCode = `C${Date.now().toString(36).slice(-5).toUpperCase()}`;
    await clickTestId(page, "private-room-choose-create");
    await page.waitFor(`document.querySelector('[data-testid="private-room-setup"]')?.dataset.path === "create"`);
    for (const viewport of VIEWPORTS) await measureCreate(viewport);
    await setViewport(VIEWPORTS[1]);
    await fillTestId(page, "private-room-join-code", partyCode);
    await clickTestId(page, "private-room-create");
    await page.waitFor(`Boolean(document.querySelector('[data-testid="private-room-start"]'))`);

    async function joinGuests(from, to) {
      for (let index = from; index < to; index += 1) {
        const { status } = await post("/api/private-rooms", {
          action: "join",
          code: partyCode,
          playerId: `crowd-${index}-${randomUUID()}`,
          name: index === 1 ? "W".repeat(24) : `P${String(index).padStart(3, "0")}`,
        });
        if (status !== 200) throw new Error(`Guest ${index} could not join (${status}).`);
      }
    }

    async function measureLobby(expected, viewport) {
      await setViewport(viewport);
      await page.waitFor(
        `document.querySelectorAll('[data-testid="private-room-players"] li').length === ${expected}`,
        8_000,
      );
      const layout = await page.evaluate(`(() => {
        const overlap = (a, b) => Boolean(a && b && a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1);
        const boxOf = (node) => (node ? node.getBoundingClientRect() : null);
        const inView = (box) => Boolean(box && box.top >= -1 && box.bottom <= window.innerHeight + 1 && box.left >= -1 && box.right <= window.innerWidth + 1);
        const scroll = document.querySelector('[data-testid="private-room-players-scroll"]');
        const list = document.querySelector('[data-testid="private-room-players"]');
        const start = document.querySelector('[data-testid="private-room-start"]');
        const chat = document.querySelector('[data-testid="private-room-chat"]');
        const toggle = document.querySelector('[data-testid="private-room-chat-toggle"]');
        const input = document.querySelector('[data-testid="private-room-chat-input"]');
        const header = document.querySelector("header");
        const footer = document.querySelector("footer");
        const rows = [...(list?.querySelectorAll("li") ?? [])];
        const listBox = boxOf(scroll), startBox = boxOf(start), chatBox = boxOf(chat), toggleBox = boxOf(toggle), inputBox = boxOf(input);
        const hits = [];
        for (const [name, a, b] of [
          ["list/start", listBox, startBox], ["list/chat", listBox, chatBox], ["start/chat", startBox, chatBox],
          ["start/toggle", startBox, toggleBox], ["input/toggle", inputBox, toggleBox], ["start/header", startBox, boxOf(header)],
        ]) if (overlap(a, b)) hits.push(name);
        if (footer && getComputedStyle(footer).display !== "none") {
          for (const [name, a] of [["start/footer", startBox], ["chat/footer", chatBox], ["toggle/footer", toggleBox]]) {
            if (overlap(a, boxOf(footer))) hits.push(name);
          }
        }
        const visibleRows = rows.filter((row) => {
          const box = row.getBoundingClientRect();
          return listBox && box.bottom > listBox.top + 2 && box.top < listBox.bottom - 2 && box.height > 8;
        }).length;
        return {
          count: document.querySelector('[data-testid="private-room-player-count"]')?.textContent?.trim() ?? "",
          rows: rows.length,
          visibleRows,
          listH: listBox ? Math.round(listBox.height) : 0,
          pageOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          startInView: inView(startBox),
          chatInView: inView(toggleBox),
          inputInView: inView(inputBox),
          listInView: inView(listBox) && (listBox?.height ?? 0) >= 48,
          stacked: Boolean(listBox && startBox && chatBox && toggleBox && inputBox) &&
            startBox.top + 1 >= listBox.bottom && chatBox.top + 1 >= startBox.bottom &&
            toggleBox.top + 1 >= chatBox.bottom && toggleBox.top + 1 >= inputBox.bottom,
          listScrolls: Boolean(scroll) && listBox && listBox.height >= 48 && scroll.scrollHeight > listBox.height + 1,
          rowOverflow: rows.some((row) => row.scrollWidth > (scroll?.clientWidth ?? 0) + 2),
          hits,
        };
      })()`);
      const label = `${expected} players @ ${viewport.name}`;
      if (
        layout.rows !== expected ||
        layout.count !== `${expected}/${PRIVATE_ROOM_PLAYER_MAX}` ||
        layout.pageOverflowX ||
        !layout.startInView ||
        !layout.chatInView ||
        !layout.inputInView ||
        !layout.listInView ||
        layout.visibleRows < 1 ||
        !layout.stacked ||
        layout.hits.length ||
        (expected >= 20 && !layout.listScrolls) ||
        layout.rowOverflow
      ) {
        throw new Error(`${label} failed: ${JSON.stringify(layout)}`);
      }
    }

    for (const [from, to] of [
      [1, 1],
      [1, 20],
      [20, 50],
      [50, PRIVATE_ROOM_PLAYER_MAX],
    ]) {
      if (to > from) await joinGuests(from, to);
      for (const viewport of VIEWPORTS) await measureLobby(to, viewport);
    }

    const extra = await post("/api/private-rooms", {
      action: "join",
      code: partyCode,
      playerId: `crowd-late-${randomUUID()}`,
      name: "Nope",
    });
    if (extra.status !== 409 || extra.body?.error !== "This party is full.") {
      throw new Error(`101st join was ${extra.status} ${JSON.stringify(extra.body)}.`);
    }
    await assertStays(
      page,
      `document.querySelectorAll('[data-testid="private-room-players"] li').length === ${PRIVATE_ROOM_PLAYER_MAX}`,
      1_200,
    );

    await setViewport(VIEWPORTS[1]);
    await clickTestId(page, "private-room-start");
    await page.waitFor(
      `document.querySelectorAll('[data-testid="private-room-ranking"] li').length === ${PRIVATE_ROOM_PLAYER_MAX}`,
      12_000,
    );
    for (const viewport of VIEWPORTS) {
      await setViewport(viewport);
      await page.evaluate(
        `document.querySelector('[data-testid="private-room-play-dock"]')?.scrollIntoView({ block: "nearest" })`,
      );
      const play = await page.evaluate(`(() => {
        const overlap = (a, b) => Boolean(a && b && a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1);
        const boxOf = (node) => (node ? node.getBoundingClientRect() : null);
        const dock = document.querySelector('[data-testid="private-room-play-dock"]');
        const ranking = document.querySelector('[data-testid="private-room-ranking"]');
        const chat = document.querySelector('[data-testid="private-room-chat-toggle"]');
        const header = document.querySelector("header");
        const answers = [...document.querySelectorAll('[data-testid="arcade-answer"]')];
        const sideRail = document.querySelector('[aria-label="Your session"]');
        if (!dock || !ranking || !chat) return null;
        const box = dock.getBoundingClientRect(), rankBox = ranking.getBoundingClientRect();
        const rows = [...ranking.querySelectorAll("li")];
        const hits = [];
        for (const [name, target] of [
          ["header", boxOf(header)],
          ["volume", boxOf(document.querySelector('[data-testid="game-volume"]'))],
          ["timer", boxOf(document.querySelector('[data-testid="round-timer"]'))],
        ]) if (overlap(box, target)) hits.push(name);
        if (answers.some((node) => overlap(box, node.getBoundingClientRect()))) hits.push("answers");
        if (sideRail && getComputedStyle(sideRail).visibility !== "hidden" && overlap(box, boxOf(sideRail))) hits.push("streak-rail");
        return {
          rows: rows.length,
          inView: box.top >= -1 && box.bottom <= window.innerHeight + 1 && box.left >= -1 && box.right <= window.innerWidth + 1,
          belowHeader: header ? box.top + 1 >= header.getBoundingClientRect().bottom : false,
          rankScrolls: ranking.scrollHeight > ranking.clientHeight + 1,
          chatUnder: chat.getBoundingClientRect().top + 1 >= rankBox.bottom,
          rowOverflow: rows.some((row) => row.scrollWidth > ranking.clientWidth + 2),
          pageOverflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          hits,
        };
      })()`);
      if (
        !play ||
        play.rows !== PRIVATE_ROOM_PLAYER_MAX ||
        !play.inView ||
        !play.belowHeader ||
        play.hits.length ||
        !play.rankScrolls ||
        !play.chatUnder ||
        play.rowOverflow ||
        play.pageOverflowX
      ) {
        throw new Error(`Play dock failed @ ${viewport.name}: ${JSON.stringify(play)}`);
      }
    }
    console.log(
      `Validated party crowd layout at 1, 20, 50, and ${PRIVATE_ROOM_PLAYER_MAX} players across 6 viewports.`,
    );
  } finally {
    await page.close();
  }
}

async function checkPartyEnded() {
  const { page } = await browser.newPage({ viewport: { width: 1400, height: 1000 }, isolated: true });
  const requests = [];
  page.cdp.on("Network.requestWillBeSent", (params) => requests.push({ at: Date.now(), url: params.request.url }));
  const hostId = `ended-host-${randomUUID()}`;
  await page.addInitScript(`sessionStorage.setItem("queue-arcade:player:v2:tab", ${JSON.stringify(hostId)});`);

  async function expectEnded(label, code, otherIds) {
    for (const playerId of otherIds) await post("/api/private-rooms/leave", { code, playerId });
    const left = await post("/api/private-rooms/leave", { code, playerId: hostId });
    if (left.status !== 200) throw new Error(`${label}: could not end the party (${left.status}).`);
    await page.waitFor(
      `(() => { const s = ${ENDED_STATE}; return s.path === "choose" && (s.notice ?? "").startsWith(${JSON.stringify(ENDED)}); })()`,
      8_000,
    );
    const shownAt = Date.now();
    const first = await page.evaluate(ENDED_STATE);
    if (first.url !== "/party" || first.phase !== "lobby") {
      throw new Error(`${label}: ended party left state ${JSON.stringify(first)}.`);
    }
    await assertStays(
      page,
      `JSON.stringify((${ENDED_STATE}).doors) === ${JSON.stringify(JSON.stringify(first.doors))}`,
      2_500,
      `${label}: party doors moved while ended notice showed.`,
    );
    const deadPolls = requests.filter(
      (request) => request.at > shownAt + 500 && request.url.includes("/api/") && request.url.includes(code),
    );
    if (deadPolls.length) {
      throw new Error(`${label}: tab kept polling ended party (${deadPolls.length}× ${deadPolls[0].url}).`);
    }
  }

  try {
    const waitCode = `W${Date.now().toString(36).slice(-6).toUpperCase()}`;
    if (
      (await post("/api/private-rooms", { playerId: hostId, code: waitCode, name: "Host", games: ["trivia"] }))
        .status !== 200
    ) {
      throw new Error("waiting room: could not create party.");
    }
    await page.goto(`${appUrl}/play?room=${waitCode}`);
    await page.waitFor(`Boolean(document.querySelector('[data-testid="private-room-wait"] > div'))`, 20_000);
    await expectEnded("waiting room", waitCode, []);

    const playCode = `P${Date.now().toString(36).slice(-6).toUpperCase()}`;
    const guestId = `ended-guest-${randomUUID()}`;
    if (
      (await post("/api/private-rooms", { playerId: hostId, code: playCode, name: "Host", games: ["trivia"] }))
        .status !== 200
    ) {
      throw new Error("mid-game: could not create party.");
    }
    if (
      (await post("/api/private-rooms", { action: "join", code: playCode, playerId: guestId, name: "Guest" }))
        .status !== 200
    ) {
      throw new Error("mid-game: guest could not join.");
    }
    if ((await post("/api/private-rooms/start", { playerId: hostId, code: playCode })).status !== 200) {
      throw new Error("mid-game: could not start party.");
    }
    await page.goto(`${appUrl}/play?room=${playCode}`);
    await page.waitFor(
      `Boolean(document.querySelector('[data-testid="private-room-play-dock"]')) && ["answering","reveal"].includes(document.querySelector("main")?.dataset.phase)`,
      30_000,
    );
    await expectEnded("mid-game", playCode, [guestId]);

    await clickTestId(page, "private-room-choose-create");
    await page.waitFor(`document.querySelector('[data-testid="private-room-setup"]')?.dataset.path === "create"`);
    await clickTestId(page, "private-room-leave");
    await page.waitFor(`document.querySelector('[data-testid="private-room-setup"]')?.dataset.path === "choose"`);
    const afterBack = await page.evaluate(ENDED_STATE);
    if (afterBack.notice) throw new Error(`Party-ended notice came back after Create → Back ("${afterBack.notice}").`);
    console.log("Validated party-ended handling in waiting room and mid-game, with no dead polling.");
  } finally {
    await page.close();
  }
}

async function checkBackLeavesWaitLobby() {
  const { page } = await browser.newPage({ viewport: { width: 1400, height: 1000 }, isolated: true });
  const hostId = `back-host-${randomUUID()}`;
  const code = `B${Date.now().toString(36).slice(-6).toUpperCase()}`;
  const hostRoster = async () => {
    const { status, body } = await post("/api/private-rooms", { action: "touch", code, playerId: hostId });
    if (status !== 200) throw new Error(`Back from wait lobby: host touch failed (${status}).`);
    return (body.privateRoom?.players ?? []).length;
  };
  try {
    if (
      (await post("/api/private-rooms", { playerId: hostId, code, name: "Host", games: ["trivia"] })).status !== 200
    ) {
      throw new Error("Back from wait lobby: could not create party.");
    }
    await page.goto(`${appUrl}/party`);
    await page.waitFor(`document.querySelector("main")?.dataset.clientReady === "true"`);
    await clickTestId(page, "private-room-choose-join");
    await page.waitFor(`document.querySelector('[data-testid="private-room-setup"]')?.dataset.path === "join"`);
    await fillTestId(page, "private-room-join-code", code);
    await clickTestId(page, "private-room-join");
    await page.waitFor(`Boolean(document.querySelector('[data-testid="private-room-wait"]'))`, 8_000);
    if ((await hostRoster()) !== 2) throw new Error("Back from wait lobby: guest never joined.");

    await page.evaluate("history.back()");
    await page.waitFor(
      `location.pathname === "/party" && document.querySelector('[data-testid="private-room-setup"]')?.dataset.path === "choose" && !document.querySelector('[data-testid="private-room-wait"]')`,
      5_000,
    );
    const leftBy = Date.now() + 5_000;
    while ((await hostRoster()) !== 1) {
      if (Date.now() > leftBy) throw new Error("Back from wait lobby kept the guest in the party.");
      await pause(200);
    }
    const stayUntil = Date.now() + PRIVATE_ROOM_POLL_MS * 3;
    while (Date.now() < stayUntil) {
      if ((await hostRoster()) !== 1) throw new Error("Back from wait lobby: guest rejoined the party.");
      await pause(200);
    }
    console.log("Validated Back from the party wait lobby leaves the party.");
  } finally {
    await page.close();
  }
}

try {
  await checkPreviewsAndActivePlay();
  await checkLobbyNamesChatAndHandoff();
  await checkCrossProfileNickSync();
  await checkPartyCrowd();
  await checkPartyEnded();
  await checkBackLeavesWaitLobby();
} finally {
  await browser.close();
}
