import { describe, expect, it } from "vitest";
import { shouldHandleAnswerShortcut } from "../src/lib/answer-shortcuts.mjs";

describe("answer shortcuts", () => {
  it.each([
    ["Ctrl+A", { key: "a", ctrlKey: true }],
    ["Ctrl+C", { key: "c", ctrlKey: true }],
    ["Ctrl+D", { key: "d", ctrlKey: true }],
    ["Meta+A", { key: "a", metaKey: true }],
    ["Alt+1", { key: "1", altKey: true }],
    ["handled Enter", { key: "Enter", defaultPrevented: true }],
    ["composition Enter", { key: "Enter", isComposing: true }],
    ["composition key code", { key: "Enter", keyCode: 229 }],
  ])("leaves %s to its existing action", (_name, event) => {
    expect(shouldHandleAnswerShortcut(event)).toBe(false);
  });

  it("does not require browser globals or an element target", () => {
    expect(shouldHandleAnswerShortcut({ key: "1" })).toBe(true);
    expect(shouldHandleAnswerShortcut({ key: "1", target: null })).toBe(true);
    expect(shouldHandleAnswerShortcut({ key: "1", target: {} })).toBe(true);
  });

  it.each(["defaultPrevented", "ctrlKey", "metaKey", "altKey", "isComposing"])(
    "preserves %s even in the allowed search field",
    (flag) => {
      const input = {};
      expect(shouldHandleAnswerShortcut({ key: "Enter", target: input, [flag]: true }, { allowedInput: input })).toBe(
        false,
      );
    },
  );
});
