#!/usr/bin/env node

/**
 * Presses answer keys on real focused controls and checks which ones the shortcut handler takes.
 */

import { readFile } from "node:fs/promises";
import { chromium } from "playwright";

const moduleSource = await readFile(new URL("../src/lib/answer-shortcuts.mjs", import.meta.url), "utf8");

const controls = [
  ["input", "<input />"],
  ["textarea", "<textarea></textarea>"],
  ["select", "<select><option>One</option><option>Two</option></select>"],
  ["button", "<button type='button'>Pick</button>"],
  ["link", "<a href='#here'>Link</a>"],
  ["contenteditable", "<div contenteditable>Edit</div>"],
  ["role-textbox", "<div role='textbox' tabindex='0'>Text</div>"],
  ["role-button", "<div role='button' tabindex='0'>Button</div>"],
  ["role-link", "<span role='link' tabindex='0'>Link</span>"],
  ["role-slider", "<div role='slider' tabindex='0' aria-valuenow='1'>Slider</div>"],
  ["role-combobox", "<div role='combobox' tabindex='0'>Combo</div>"],
  ["role-token", "<div role='presentation button' tabindex='0'>Two roles</div>"],
  ["range", "<input type='range' />"],
];

const html = `<!doctype html>
<body>
  ${controls.map(([id, markup]) => markup.replace(/^<(\w+)/, `<$1 data-case="${id}"`)).join("\n  ")}
  <div><span data-case="plain-span" tabindex="-1">Plain text</span></div>
  <input data-case="search" />
  <input data-case="other-input" />
  <button type="button" data-case="search-button">Search</button>
</body>`;

const browser = await chromium.launch({
  headless: true,
  executablePath: process.env.BROWSER_EXECUTABLE || undefined,
  args: ["--mute-audio"],
});
const failures = [];

try {
  const page = await browser.newPage();
  await page.setContent(html);
  await page.addScriptTag({
    type: "module",
    content: `${moduleSource}
window.shouldHandleAnswerShortcut = shouldHandleAnswerShortcut;
window.shortcutResults = [];
window.addEventListener("keydown", (event) => {
  const search = document.querySelector('[data-case="search"]');
  window.shortcutResults.push({
    key: event.key,
    handled: shouldHandleAnswerShortcut(event),
    handledWithSearch: shouldHandleAnswerShortcut(event, { allowedInput: search }),
  });
}, true);`,
  });
  await page.waitForFunction(() => typeof window.shouldHandleAnswerShortcut === "function");

  const press = async (selector, key) => {
    await page.evaluate(() => {
      window.shortcutResults = [];
    });
    if (selector) await page.focus(selector);
    else await page.evaluate(() => document.activeElement?.blur());
    await page.keyboard.press(key);
    const [result] = await page.evaluate(() => window.shortcutResults);
    if (!result) throw new Error(`No keydown reached the window for ${key} on ${selector ?? "the page"}.`);
    return result;
  };
  const expectHandled = (label, actual, expected) => {
    if (actual !== expected) failures.push(`${label}: expected ${expected}, got ${actual}`);
  };

  for (const [id] of controls) {
    for (const key of ["Enter", " ", "1"]) {
      const result = await press(`[data-case="${id}"]`, key);
      expectHandled(`${JSON.stringify(key)} in ${id}`, result.handled, false);
    }
  }

  const textNode = await page.evaluate(() => {
    window.shortcutResults = [];
    const button = document.querySelector('[data-case="button"]');
    button.firstChild.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    return window.shortcutResults[0]?.handled;
  });
  expectHandled("Enter from the text node inside a button", textNode, false);

  for (const key of ["1", "a", "Shift+A"]) {
    expectHandled(`${key} on the page`, (await press(null, key)).handled, true);
    expectHandled(`${key} on plain text`, (await press('[data-case="plain-span"]', key)).handled, true);
  }

  expectHandled(
    "Enter in the allowed search field",
    (await press('[data-case="search"]', "Enter")).handledWithSearch,
    true,
  );
  expectHandled("Enter in another input", (await press('[data-case="other-input"]', "Enter")).handledWithSearch, false);
  expectHandled(
    "Enter on a button beside the search field",
    (await press('[data-case="search-button"]', "Enter")).handledWithSearch,
    false,
  );
} finally {
  await browser.close();
}

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log(`Answer shortcuts skip ${controls.length} focused control types and take keys on the page.`);
