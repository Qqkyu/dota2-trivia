#!/usr/bin/env node

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { LIVE_ROUND_GAMES } from "../src/lib/arcade-games.mjs";
import { openPlaywrightBrowser } from "./lib/playwright-browser.mjs";
import { createRussianCopyInspector } from "./lib/russian-copy.mjs";

const appUrl = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const json = { "Content-Type": "application/json", Origin: new URL(appUrl).origin };

const units = JSON.parse(readFileSync("scripts/data/i18n/ru.units.json", "utf8"));
const englishLeft = createRussianCopyInspector(units.names);
const RAW_KEY = /\b(?:round|lobby|wait|session|party|profile|privacy|calibration|shell|meta)\.[a-z]+[A-Za-z.]*/;

const post = async (path, body) => {
  const response = await fetch(`${appUrl}${path}`, { method: "POST", headers: json, body: JSON.stringify(body) });
  return response.status;
};

const hostId = randomUUID();
const problems = [];

function inspect(where, text, overflow) {
  if (!/[а-яё]{3}/i.test(text)) problems.push(`${where}: no Russian text at all`);
  const key = RAW_KEY.exec(text);
  if (key) problems.push(`${where}: raw message key ${key[0]}`);
  for (const line of englishLeft(text).slice(0, 3)) problems.push(`${where}: English line: ${line.slice(0, 90)}`);
  if (overflow > 2) problems.push(`${where}: the page scrolls sideways by ${overflow}px`);
}

const snapshot = `({ text: document.body.innerText, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth, lang: document.documentElement.lang })`;
const settle = (page) =>
  page.evaluate(
    "document.fonts.ready.then(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))",
  );

const browser = await openPlaywrightBrowser({ viewport: { width: 1400, height: 900 } });
try {
  const { page } = await browser.newPage({ viewport: { width: 1400, height: 900 }, locale: "ru" });
  await page.addInitScript(`sessionStorage.setItem("queue-arcade:player:v2:tab", ${JSON.stringify(hostId)});`);

  for (const path of ["/", "/party", "/profile", "/privacy", "/calibration"]) {
    await page.goto(`${appUrl}${path}`);
    await page.waitFor(`document.readyState === "complete" && document.body.innerText.length > 80`);
    await settle(page);
    const seen = await page.evaluate(snapshot);
    if (seen.lang !== "ru") problems.push(`${path}: <html lang> is ${seen.lang}`);
    inspect(path, seen.text, seen.overflow);
  }

  for (const game of LIVE_ROUND_GAMES) {
    const code = `R${Date.now().toString(36).slice(-5).toUpperCase()}`;
    if ((await post("/api/private-rooms", { playerId: hostId, code, name: "Тест", games: [game] })) !== 200) {
      throw new Error(`${game}: could not create a party.`);
    }
    if ((await post("/api/private-rooms/start", { playerId: hostId, code })) !== 200) {
      throw new Error(`${game}: could not start the party.`);
    }
    await page.goto(`${appUrl}/play?room=${code}`);
    await page.waitFor(`document.querySelector("main")?.dataset.clientReady === "true"`);
    await page.waitFor(
      `document.querySelector("main")?.dataset.phase === "answering" && document.querySelector('[data-testid="public-room"]')?.dataset.roundGame === ${JSON.stringify(game)}`,
      40_000,
    );
    await settle(page);
    const answering = await page.evaluate(snapshot);
    inspect(`${game} answering`, answering.text, answering.overflow);
    await page.waitFor(`document.querySelector("main")?.dataset.phase === "reveal"`, 25_000);
    await settle(page);
    const reveal = await page.evaluate(snapshot);
    inspect(`${game} reveal`, reveal.text, reveal.overflow);
    await post("/api/private-rooms/leave", { playerId: hostId, code });
  }
} finally {
  await browser.close();
}

if (problems.length) {
  console.error(problems.join("\n"));
  process.exit(1);
}
console.log(`Validated Russian on 5 pages and ${LIVE_ROUND_GAMES.length} round types, in play and at the reveal.`);
