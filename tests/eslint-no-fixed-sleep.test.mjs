import { RuleTester } from "eslint";
import { describe, it } from "vitest";
import noFixedSleep from "../eslint/no-fixed-sleep.mjs";

RuleTester.describe = describe;
RuleTester.it = it;

new RuleTester({ languageOptions: { ecmaVersion: 2024, sourceType: "module" } }).run("no-fixed-sleep", noFixedSleep, {
  valid: [
    "while (!(await ready())) await delay(100);",
    "for (let i = 0; i < 10; i += 1) { if (await done()) break; await sleep(50); }",
    "await page.waitFor(`Boolean(document.querySelector('main'))`, 5_000);",
    "async function waitJson(url) { while (true) { if (await ok(url)) return; await delay(250); } }",
  ],
  invalid: [
    { code: "await delay(250); assert.ok(await page.evaluate('x'));", errors: [{ messageId: "fixed" }] },
    { code: "await page.waitForTimeout(800);", errors: [{ messageId: "fixed" }] },
    { code: "await new Promise((resolve) => setTimeout(resolve, 400));", errors: [{ messageId: "fixed" }] },
    { code: "while (ok) { const run = async () => { await sleep(10); }; }", errors: [{ messageId: "fixed" }] },
  ],
});
