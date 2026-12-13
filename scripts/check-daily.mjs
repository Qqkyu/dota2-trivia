#!/usr/bin/env node

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openPlaywrightBrowser } from "./lib/playwright-browser.mjs";

const appUrl = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const SLOTS = ["fogged-vision", "soundcheck", "echo-hunt", "quote-hunt", "flashback", "estimate"];

const browser = await openPlaywrightBrowser({
  viewport: { width: 1400, height: 1100 },
  args: ["--autoplay-policy=no-user-gesture-required"],
});
const { page } = browser;

async function shot(name) {
  if (!process.env.SHOT_DIR) return;
  const { data } = await page.send("Page.captureScreenshot", { format: "png" });
  await writeFile(join(process.env.SHOT_DIR, name), Buffer.from(data, "base64"));
}

async function open(path) {
  await page.goto(`${appUrl}${path}`);
  await page.waitFor(`document.readyState === "complete"`);
}

const click = (selector) =>
  page.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) throw new Error("Missing " + ${JSON.stringify(selector)});
    element.click();
    return true;
  })()`);

const state = () =>
  page.evaluate(`(() => {
    const daily = document.querySelector('[data-testid="daily"]');
    return {
      state: daily?.dataset.state ?? null,
      slot: Number(daily?.dataset.slot ?? -1),
      game: document.querySelector('[data-testid="daily-round"]')?.dataset.game ?? null,
      worth: document.querySelector('[data-testid="daily-worth"]')?.textContent ?? "",
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  })()`);

async function answerCurrent(game) {
  if (game === "estimate") {
    await page.evaluate(`(() => {
      const input = document.querySelector('[data-testid="daily-estimate-range"]');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(input, input.max);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      input.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    })()`);
    await click('[data-testid="daily-estimate-lock"]');
    return;
  }
  const mode = await page.evaluate(`(() => {
    if (document.querySelector('[data-testid="hero-picker-hero"]')) return "hero";
    if (document.querySelector('[data-testid="shopkeeper-store-item"]')) return "item";
    if (document.querySelector('[data-testid="flashback-year-lock"]')) return "year";
    if (document.querySelector('[data-testid="flashback-order-card"]')) return "order";
    if (document.querySelector('[data-testid="daily-choice"]')) return "choice";
    return "none";
  })()`);
  if (mode === "hero") await click('[data-testid="hero-picker-hero"]');
  else if (mode === "item") await click('[data-testid="shopkeeper-store-item"]');
  else if (mode === "year") await click('[data-testid="flashback-year-lock"]');
  else if (mode === "choice") await click('[data-testid="daily-choice"]');
  else if (mode === "order") {
    for (let index = 0; index < 4; index += 1) {
      await page.evaluate(
        `document.querySelector('[data-testid="flashback-order-card"][data-selected="false"]:not([disabled])')?.click()`,
      );
      await page.waitFor(
        `document.querySelectorAll('[data-testid="flashback-order-card"][data-selected="true"]').length === ${index + 1}`,
      );
    }
  } else throw new Error(`Round ${game} showed no answer control.`);
}

try {
  await open("/");
  await page.waitFor(`Boolean(document.querySelector('[data-testid="daily-start"]'))`);
  const lobby = await page.evaluate(`(() => {
    const daily = document.querySelector('[data-testid="daily-start"]');
    const live = document.querySelector('[data-testid="start-arcade"]');
    return {
      href: daily.getAttribute("href"),
      text: daily.textContent,
      first: Boolean(live) && Boolean(daily.compareDocumentPosition(live) & Node.DOCUMENT_POSITION_FOLLOWING),
    };
  })()`);
  if (lobby.href !== "/daily" || !/daily/i.test(lobby.text) || !lobby.first) {
    throw new Error(`The lobby does not lead with the daily: ${JSON.stringify(lobby)}`);
  }

  await page.waitFor(`document.querySelector("main")?.dataset.clientReady === "true"`);
  await click('[aria-label="Mute game sounds"]');
  await page.waitFor(`Boolean(document.querySelector('[data-muted="true"] [data-testid="game-volume"]'))`);
  await click('[data-testid="daily-start"]');
  await page.waitFor(`document.querySelector('[data-testid="daily"]')?.dataset.state === "answering"`);
  await page.waitFor(`Boolean(document.querySelector('[data-testid="daily-round"]'))`);
  const intro = await page.evaluate(`Boolean(document.querySelector('[data-testid="daily-intro"]'))`);
  if (!intro) throw new Error("The first round does not explain the daily.");
  await shot("daily-round-1.png");

  const before = await page.evaluate(
    `document.querySelector('[data-testid="daily-fog-image"]')?.getAttribute("src") ?? ""`,
  );
  if (!before.includes("stage=1") || !(await state()).worth.includes("3")) {
    throw new Error(`Round 1 did not start at the first clue for 3 points: ${before}`);
  }
  const imageStatus = await page.evaluate(`fetch(${JSON.stringify(before)}).then((response) => response.status)`);
  if (imageStatus !== 200) throw new Error(`The daily fog image answered ${imageStatus}.`);
  await click('[data-testid="daily-open-clue"]');
  await page.waitFor(
    `(document.querySelector('[data-testid="daily-fog-image"]')?.getAttribute("src") ?? "").includes("stage=2")`,
  );
  if (!(await state()).worth.includes("2")) throw new Error("Opening a clue did not lower the round to 2 points.");

  const other = (await browser.newPage()).page;
  const lobbyTab = (await browser.newPage()).page;
  await other.goto(`${appUrl}/daily`);
  await other.waitFor(`Boolean(document.querySelector('[data-testid="daily-round"]'))`);
  await lobbyTab.goto(`${appUrl}/`);
  await lobbyTab.waitFor(`document.querySelector("main")?.dataset.clientReady === "true"`);

  const verdicts = [];
  for (let slot = 0; slot < SLOTS.length; slot += 1) {
    await page.waitFor(
      `document.querySelector('[data-testid="daily"]')?.dataset.slot === "${slot}" && Boolean(document.querySelector('[data-testid="daily-round"]'))`,
    );
    const current = await state();
    if (current.game !== SLOTS[slot]) throw new Error(`Round ${slot + 1} is ${current.game}, not ${SLOTS[slot]}.`);
    if (current.overflow) throw new Error(`Round ${slot + 1} overflows the page width.`);
    if (SLOTS[slot] === "quote-hunt") {
      await click('[data-testid="daily-open-clue"]');
      await page.waitFor(`document.querySelectorAll('[data-testid="daily-hints"] li').length === 1`);
      await click('[data-testid="daily-open-clue"]');
      await page.waitFor(`document.querySelectorAll('[data-testid="daily-hints"] li').length === 2`);
      if (await page.evaluate(`Boolean(document.querySelector('[data-testid="daily-open-clue"]'))`)) {
        throw new Error("Quote Hunt offered a fourth clue.");
      }
    }
    if (SLOTS[slot] === "soundcheck" || SLOTS[slot] === "echo-hunt") {
      await page.page.evaluate(() => {
        const play = HTMLMediaElement.prototype.play;
        window.cluePlayed = false;
        HTMLMediaElement.prototype.play = async function () {
          HTMLMediaElement.prototype.play = play;
          await play.call(this);
          window.cluePlayed = this.volume > 0 && !this.muted;
        };
      });
      await click('[data-testid="daily-play-sound"]');
      await page.waitFor("window.cluePlayed", 5_000);
    }
    await answerCurrent(SLOTS[slot]);
    await page.waitFor(`document.querySelector('[data-testid="daily"]')?.dataset.state === "reveal"`);
    const verdict = await page.evaluate(
      `Number(document.querySelector('[data-testid="daily-verdict"]')?.dataset.points ?? -1)`,
    );
    const allowed = slot === 0 ? [0, 2] : slot === 3 ? [0, 1] : [0, 1, 2, 3];
    if (!allowed.includes(verdict)) throw new Error(`Round ${slot + 1} scored ${verdict}, outside ${allowed}.`);
    if (SLOTS[slot] === "estimate") {
      const answer = await page.evaluate(
        `document.querySelector('[data-testid="daily-estimate-answer"]')?.textContent ?? ""`,
      );
      if (!/\d/.test(answer)) throw new Error(`The estimate reveal shows no answer: ${answer}`);
    }
    verdicts.push(verdict);
    if (slot === 0) await shot("daily-reveal-1.png");
    await click('[data-testid="daily-next-round"]');
  }

  await page.waitFor(`document.querySelector('[data-testid="daily"]')?.dataset.state === "finished"`);
  await page.waitFor(
    `["ready", "failed"].includes(document.querySelector('[data-testid="daily-crowd"]')?.dataset.summary)`,
  );
  const crowd = await page.evaluate(`(() => {
    const element = document.querySelector('[data-testid="daily-crowd"]');
    return { status: element?.dataset.summary ?? "", text: element?.textContent ?? "" };
  })()`);
  if (crowd.status !== "ready") throw new Error(`The finish was not saved: ${JSON.stringify(crowd)}`);
  if (!/\d|nobody|никто/i.test(crowd.text)) throw new Error(`The crowd line is wrong: ${JSON.stringify(crowd)}`);
  await shot("daily-finished.png");
  const finished = await page.evaluate(`(() => ({
    share: document.querySelector('[data-testid="daily-share-text"]')?.textContent ?? "",
    streak: document.querySelector('[data-testid="daily-streak"]')?.textContent ?? "",
    marks: [...document.querySelectorAll('[data-testid="daily-result-grid"] li')].map((item) => Number(item.dataset.points)),
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
  }))()`);
  const total = verdicts.reduce((sum, value) => sum + value, 0);
  const marks = verdicts.map((value) => ["⬛", "🟧", "🟨", "🟩"][value]).join("");
  const shareMatch = new RegExp(`^Queue Daily #(\\d+) ${total}/18\\n${marks}\\nhttps?://\\S+/daily$`);
  if (!shareMatch.test(finished.share)) throw new Error(`Share text is wrong: ${JSON.stringify(finished.share)}`);
  if (JSON.stringify(finished.marks) !== JSON.stringify(verdicts)) throw new Error("The result grid lost a round.");
  if (!/^1\b/.test(finished.streak)) throw new Error(`A first daily should start a 1-day streak: ${finished.streak}`);
  if (finished.overflow) throw new Error("The end screen overflows the page width.");
  const day = Number(shareMatch.exec(finished.share)[1]);
  await other.waitFor(
    `document.querySelector('[data-testid="daily-share-text"]')?.textContent === ${JSON.stringify(finished.share)}`,
    5_000,
  );
  await lobbyTab.waitFor(
    `/${total} of 18/.test(document.querySelector('[data-testid="daily-start"]')?.textContent ?? "")`,
    5_000,
  );

  const summary = await fetch(`${appUrl}/api/daily/summary?day=${day}&total=${total}`).then((response) =>
    response.json(),
  );
  if (!(summary.summary?.players >= 1)) throw new Error(`The finish was not counted: ${JSON.stringify(summary)}`);

  await open("/daily");
  await page.waitFor(`document.querySelector('[data-testid="daily"]')?.dataset.state === "finished"`);
  const reloaded = await page.evaluate(`document.querySelector('[data-testid="daily-share-text"]')?.textContent ?? ""`);
  if (reloaded !== finished.share) throw new Error("The finished daily changed after a reload.");
  await open("/");
  await page.waitFor(`/${total}/.test(document.querySelector('[data-testid="daily-start"]')?.textContent ?? "")`);

  await page.waitFor(`Boolean(document.querySelector('[data-muted="true"] [data-testid="game-volume"]'))`);

  await page.send("Emulation.setDeviceMetricsOverride", {
    width: 360,
    height: 780,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await open("/daily");
  await page.waitFor(`document.querySelector('[data-testid="daily"]')?.dataset.state === "finished"`);
  await shot("daily-finished-phone.png");
  if (await page.evaluate(`document.documentElement.scrollWidth > document.documentElement.clientWidth`)) {
    throw new Error("The daily end screen overflows a 360 px phone.");
  }

  console.log(
    `Validated Queue Daily #${day}: six rounds, clue costs, reveals, share text, streak, reload and phone width.`,
  );
} catch (error) {
  await shot("daily-failure.png").catch(() => undefined);
  throw error;
} finally {
  await browser.close();
}
