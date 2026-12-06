#!/usr/bin/env node

import { openPlaywrightBrowser, waitUntil } from "./lib/playwright-browser.mjs";

const appUrl = (process.env.APP_URL ?? process.env.ARCADE_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
const MIN_TIMER_AFTER_RECOVERY = 10;
const browser = await openPlaywrightBrowser();
const { page } = browser;
const { send, evaluate } = page;
const waitFor = (expression, timeout) => page.waitFor(expression, timeout);

try {
  await page.addInitScript(`(() => {
    const originalFetch = window.fetch.bind(window);
    window.__queueArcadeResumeSmoke = { armed: false, hung: 0, aborted: 0 };

    Object.defineProperty(HTMLMediaElement.prototype, "play", {
      configurable: true,
      value() { return Promise.resolve(); }
    });

    window.fetch = (...args) => {
      const input = args[0];
      const init = args[1];
      const requestUrl = typeof input === "string" || input instanceof URL ? String(input) : input?.url;
      const requestPath = requestUrl ? new URL(requestUrl, location.href).pathname : "";
      const state = window.__queueArcadeResumeSmoke;
      const shouldHang = state?.armed && state.hung === 0 && requestPath === "/api/rounds" &&
        document.querySelector("main")?.dataset.phase === "reveal";
      if (!shouldHang) return originalFetch(...args);

      state.hung += 1;
      const signal = init?.signal ?? input?.signal;
      return new Promise((resolve, reject) => {
        const abort = () => {
          state.aborted += 1;
          reject(new DOMException("Deliberately stalled room poll aborted", "AbortError"));
        };
        if (signal?.aborted) abort();
        else signal?.addEventListener("abort", abort, { once: true });
      });
    };
  })();`);

  await page.goto(`${appUrl}/play`);
  await waitFor(
    `document.querySelector("main")?.dataset.clientReady === "true" &&
    document.querySelector("main")?.dataset.phase === "answering"`,
    35_000,
  );

  await evaluate(`window.__queueArcadeResumeSmoke.armed = true`);
  await waitFor(`document.querySelector("main")?.dataset.phase === "reveal"`, 20_000);
  await waitFor(`window.__queueArcadeResumeSmoke.hung === 1`, 10_000);
  const stalledAt = Date.now();
  const stalledRoundId = await evaluate(`document.querySelector("main")?.dataset.roundId`);

  await waitFor(
    `window.__queueArcadeResumeSmoke.aborted === 1 &&
    document.querySelector("main")?.dataset.roundId !== ${JSON.stringify(stalledRoundId)} &&
    document.querySelector("main")?.dataset.phase === "answering"`,
    20_000,
  );
  const recoveredAfterMs = Date.now() - stalledAt;

  const result = await evaluate(`({
  ...window.__queueArcadeResumeSmoke,
  phase: document.querySelector("main")?.dataset.phase,
  roundId: document.querySelector("main")?.dataset.roundId,
  timer: Number(document.querySelector('[data-testid="round-timer"]')?.textContent)
})`);

  if (
    result.hung !== 1 ||
    result.aborted !== 1 ||
    result.roundId === stalledRoundId ||
    result.phase !== "answering" ||
    result.timer < MIN_TIMER_AFTER_RECOVERY
  ) {
    throw new Error(
      `The public room did not recover from a stalled poll with at least ${MIN_TIMER_AFTER_RECOVERY} s left: ${JSON.stringify({ ...result, recoveredAfterMs })}`,
    );
  }

  const beforeLifecycleFreeze = await evaluate(`({
  phase: document.querySelector("main")?.dataset.phase,
  roundId: document.querySelector("main")?.dataset.roundId,
  timer: Number(document.querySelector('[data-testid="round-timer"]')?.textContent)
})`);
  const freezeStartedAt = Date.now();
  await send("Page.setWebLifecycleState", { state: "frozen" });
  await waitUntil(
    async () => {
      const response = await fetch(`${appUrl}/api/rounds?gameId=dota2&mode=mixed&filter=Mixed`, { cache: "no-store" });
      if (!response.ok) return false;
      const body = await response.json();
      return body.round?.id && body.round.id !== beforeLifecycleFreeze.roundId && body.round.phase === "answering";
    },
    { timeout: 35_000, interval: 250, message: "Timed out waiting for the live round to advance while frozen." },
  );
  const frozenFor = Date.now() - freezeStartedAt;
  await send("Page.setWebLifecycleState", { state: "active" });
  await waitFor(
    `document.querySelector("main")?.dataset.roundId !== ${JSON.stringify(beforeLifecycleFreeze.roundId)} &&
    Number(document.querySelector('[data-testid="round-timer"]')?.textContent) > 0`,
    10_000,
  );
  const afterLifecycleResume = await evaluate(`({
  phase: document.querySelector("main")?.dataset.phase,
  roundId: document.querySelector("main")?.dataset.roundId,
  timer: Number(document.querySelector('[data-testid="round-timer"]')?.textContent)
})`);

  if (afterLifecycleResume.roundId === beforeLifecycleFreeze.roundId || afterLifecycleResume.timer <= 0) {
    throw new Error(
      `The public room did not recover after Chrome resumed a frozen page: ${JSON.stringify(afterLifecycleResume)}`,
    );
  }

  console.log(
    JSON.stringify(
      {
        stalledRoundId,
        recoveredRoundId: result.roundId,
        recoveredAfterMs,
        timerAfterRecovery: result.timer,
        stalledRequestsAborted: result.aborted,
        lifecycleFrozenForMs: frozenFor,
        lifecycleRecoveredRoundId: afterLifecycleResume.roundId,
        recoveredWithoutInput: true,
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}
