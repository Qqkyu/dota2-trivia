#!/usr/bin/env node

import { dailyNumberForDate } from "../src/lib/daily.mjs";
import { openPlaywrightBrowser } from "./lib/playwright-browser.mjs";

const appUrl = process.env.APP_URL ?? "http://localhost:3000";
const browser = await openPlaywrightBrowser({ viewport: { width: 1400, height: 1600 } });
const { page } = browser;

async function checkLocalPlay() {
  const volume = await page.evaluate(`(() => {
    const slider = document.querySelector('[data-testid="game-volume"]');
    if (!slider) return null;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(slider, "50");
    slider.dispatchEvent(new Event("input", { bubbles: true }));
    return slider.value;
  })()`);
  if (volume !== "50") throw new Error(`Volume slider did not move (${JSON.stringify(volume)}).`);

  await page.waitFor(
    `Number(document.querySelector('[data-testid="live-room-clock"]')?.textContent?.slice(3)) >= 21`,
    25_000,
  );
  const startBox = await page.evaluate(`(() => {
    const node = document.querySelector('[data-testid="start-arcade"]');
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  })()`);
  if (!startBox) throw new Error("Play is missing.");
  await page.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: startBox.x,
    y: startBox.y,
    button: "left",
    clickCount: 1,
  });
  await page.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: startBox.x,
    y: startBox.y,
    button: "left",
    clickCount: 1,
  });

  await page.waitFor(
    `["answering","waiting","reveal"].includes(document.querySelector("main")?.dataset.phase ?? "") || Boolean(document.querySelector('[data-testid="round-entry-wait"]'))`,
    15_000,
  );
  const joinedPhase = await page.evaluate(`document.querySelector("main")?.dataset.phase ?? ""`);
  if (joinedPhase !== "waiting") {
    throw new Error(`A new player joined the live round (phase ${joinedPhase}) instead of waiting for the next one.`);
  }
  const waitState = await page.evaluate(`(() => {
    const wait = document.querySelector('[data-testid="round-entry-wait"]');
    if (!wait) return { kind: "none" };
    const text = wait.textContent ?? "";
    return {
      kind: "wait",
      tips: Boolean(document.querySelector('[data-testid="entry-wait-tips"]')),
      joining: /joining/i.test(text),
    };
  })()`);
  if (waitState.kind === "wait" && !waitState.tips && !waitState.joining) {
    throw new Error("Entry wait has neither tips nor Joining.");
  }
  await page.waitFor(`document.querySelector("main")?.dataset.phase === "answering"`, 45_000);
  await page.evaluate(`(() => {
    const tips = document.querySelector('[data-testid="entry-wait-tips"]');
    const search = document.querySelector('[data-testid="shopkeeper-search-field"], [data-testid="shopkeeper-search"] input');
    if (search instanceof HTMLInputElement) {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
      setter.call(search, "blink");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    }
    window.__waitTips = Boolean(tips);
    window.__shopSearch = Boolean(search);
  })()`);

  const answer = await page.evaluate(`(() => {
    const selectors = [
      '[data-testid="arcade-answer"]:not([disabled])',
      '[data-testid="hero-picker-hero"]',
      '[data-testid="shopkeeper-store-item"]',
      '[data-testid="map-choice-option"]',
      '[data-testid="value-order-card"]',
      '[data-testid="flashback-order-card"]',
    ];
    for (const selector of selectors) {
      const node = document.querySelector(selector);
      if (!node) continue;
      const rect = node.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue;
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, kind: selector };
    }
    const board = document.querySelector('[data-testid="flashback-year-slider"]');
    if (board) {
      const rect = board.getBoundingClientRect();
      return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, kind: "board" };
    }
    return { kind: "none", game: document.querySelector("main")?.dataset.questionKind ?? "" };
  })()`);
  if (!answer || answer.kind === "none") {
    throw new Error(`No answer control on the live round (${JSON.stringify(answer)}).`);
  }
  await page.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: answer.x,
    y: answer.y,
    button: "left",
    clickCount: 1,
  });
  await page.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: answer.x,
    y: answer.y,
    button: "left",
    clickCount: 1,
  });

  await page.waitFor(`document.querySelector("main")?.dataset.phase === "reveal"`, 25_000);
  const reveal = await page.evaluate(`({
    phase: document.querySelector("main")?.dataset.phase ?? "",
    split: Boolean(document.querySelector('[data-testid="crowd-split"]')),
    prompt: Boolean(document.querySelector('[data-testid="round-prompt"]')),
  })`);
  if (reveal.phase !== "reveal") {
    throw new Error(`Did not reach reveal (${JSON.stringify(reveal)}).`);
  }
  if (!reveal.prompt) {
    throw new Error("Reveal has no round prompt.");
  }

  await page.waitFor(`Boolean(document.querySelector('[data-testid="report-question"]'))`, 8_000);
  const reportBtn = await page.evaluate(`(() => {
    const node = document.querySelector('[data-testid="report-question"]');
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  })()`);
  if (!reportBtn) throw new Error("Reveal has no report control.");
  await page.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: reportBtn.x,
    y: reportBtn.y,
    button: "left",
    clickCount: 1,
  });
  await page.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: reportBtn.x,
    y: reportBtn.y,
    button: "left",
    clickCount: 1,
  });
  await page.waitFor(`Boolean(document.querySelector('[data-testid="report-reason"]'))`, 5_000);
  const reason = await page.evaluate(`(() => {
    const node = document.querySelector('[data-testid="report-reason"]');
    if (!node) return null;
    const rect = node.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  })()`);
  if (!reason) throw new Error("Report reasons did not open.");
  await page.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: reason.x,
    y: reason.y,
    button: "left",
    clickCount: 1,
  });
  await page.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: reason.x,
    y: reason.y,
    button: "left",
    clickCount: 1,
  });
  await page.waitFor(`Boolean(document.querySelector('[data-testid="report-confirmation"]'))`, 8_000);

  console.log(`Validated public play lobby → answer → reveal (${answer.kind}).`);
}

try {
  const local = ["127.0.0.1", "localhost"].includes(new URL(appUrl).hostname);
  if (!local) {
    await page.context.route("**/*", (route) =>
      ["GET", "HEAD"].includes(route.request().method()) ? route.continue() : route.abort(),
    );
  }
  await page.goto(`${appUrl}/`);
  await page.waitFor(`document.querySelector("main")?.dataset.clientReady === "true"`);
  await page.waitFor(`Boolean(document.querySelector('[data-testid="start-arcade"]'))`);
  if (new URL(page.page.url()).origin !== new URL(appUrl).origin) throw new Error("Lobby changed origin.");
  if (local) {
    await checkLocalPlay();
  } else {
    const day = dailyNumberForDate();
    const response = await fetch(`${appUrl}/api/daily/round?day=${day}&slot=0&stage=1`, {
      signal: AbortSignal.timeout(10000),
    });
    const { round } = await response.json();
    if (!response.ok || round?.day !== day || round.slot !== 0 || !round.question)
      throw new Error("Daily round unavailable.");
    console.log("Validated lobby and Daily round without playing.");
  }
} finally {
  await browser.close();
}
