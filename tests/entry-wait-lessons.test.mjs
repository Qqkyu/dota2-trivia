import { describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ENTRY_WAIT_TIPS } from "../src/lib/entry-wait-tips.mjs";
import { EntryWaitLessons } from "../src/components/arcade/entry-wait-lessons";

const shown = vi.hoisted(() => ({ tip: "keys" }));

vi.mock("@/lib/entry-wait-tips.mjs", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    shuffleEntryWaitTips: () => [...actual.ENTRY_WAIT_TIPS].sort((tip) => (tip.id === shown.tip ? -1 : 1)),
  };
});

const GRID_PANELS = ["heroes", "shop"];

function imagesIn(html, name) {
  const start = html.indexOf(`data-panel="${name}"`);
  expect(start).toBeGreaterThan(-1);
  const next = html.indexOf("data-panel=", start + 1);
  return (html.slice(start, next === -1 ? undefined : next).match(/<img/g) ?? []).length;
}

describe("entry wait lesson grids", () => {
  it.each(ENTRY_WAIT_TIPS.map((tip) => tip.id))("puts only the shown %s lesson's grid images on the page", (tip) => {
    shown.tip = tip;
    const html = renderToStaticMarkup(createElement(EntryWaitLessons));
    expect(html).toContain(`data-tip="${tip}"`);
    for (const grid of GRID_PANELS) {
      if (grid === tip) expect(imagesIn(html, grid)).toBeGreaterThan(0);
      else expect(imagesIn(html, grid)).toBe(0);
    }
  });
});
