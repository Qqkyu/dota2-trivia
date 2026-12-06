#!/usr/bin/env node
import assert from "node:assert/strict";
import { journeyBrowser, changeRound, nativeKey } from "./lib/journey-browser.mjs";
import { assertStays } from "./lib/playwright-browser.mjs";

const browser = await journeyBrowser(process.env.APP_URL ?? "http://127.0.0.1:3330");
try {
  const page = await browser.setup({ kind: "classic" });
  const announcement = `[data-testid="round-announcement"]`;
  const initial = await page.evaluate(`document.querySelector('${announcement}')?.textContent`);
  assert.match(initial ?? "", /Round 1\..*How much mana does Acid Spray cost\?/);
  await page.evaluate(
    `window.__roundAnnouncements=[];new MutationObserver(()=>window.__roundAnnouncements.push(document.querySelector('${announcement}').textContent)).observe(document.querySelector('${announcement}'),{childList:true,subtree:true,characterData:true});document.querySelector('[data-testid="arcade-answer"]').focus()`,
  );
  await nativeKey(page, "Enter");
  await page.waitFor("window.__journey.submissions.length===1");
  await changeRound(page, "window.__journey.phase='reveal'");
  await page.waitFor("document.querySelector('main').dataset.phase==='reveal'");
  await changeRound(page, "window.__journey.number+=1;window.__journey.kind='year';window.__journey.phase='answering'");
  await page.waitFor("document.querySelector('main').dataset.phase==='answering'");
  await page.waitFor(
    `/Round 2\\..*What year did Dota 2 officially release\\?/.test(document.querySelector('${announcement}')?.textContent ?? '')`,
    5_000,
  );
  await page.waitFor("document.activeElement?.dataset.testid === 'round-heading'", 5_000);
  await page.evaluate("window.dispatchEvent(new Event('focus'))");
  await assertStays(
    page,
    "window.__roundAnnouncements.filter(Boolean).length === 1",
    700,
    "Announce each round once, without timer or poll repeats",
  );
  await nativeKey(page, "Tab");
  assert.equal(await page.evaluate("document.activeElement?.dataset.testid"), "flashback-year-slider");
  await page.evaluate("document.querySelector('[data-testid=game-volume]').focus()");
  await changeRound(page, "window.__journey.number+=1");
  await assertStays(page, "document.activeElement?.dataset.testid === 'game-volume'", 300);
  console.log("PASS round announcement, one update, lost answer focus recovery, next Tab, external focus retention");
} finally {
  await browser.close();
}
