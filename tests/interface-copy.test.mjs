import { describe, expect, it } from "vitest";
import { ru } from "../src/i18n/messages/ru";
import { createTranslator } from "../src/i18n/translator";
import { accuracyRate, revealCallout, revealCalloutKey, streakBannerParts } from "../src/lib/dota-flavor.mjs";
import { preventQuestionClipboard, shouldBlockQuestionClipboard } from "../src/lib/question-guard.mjs";
import { formatPreviewLeaksAnswer, formatPreviewsFromQuestions } from "../src/lib/format-preview.mjs";
import { LIVE_ROUND_GAMES } from "../src/lib/arcade-games.mjs";
import generatedQuestions from "../src/data/questions.generated.json" with { type: "json" };
import flashbackQuestions from "../src/data/flashback-questions.json" with { type: "json" };

const t = createTranslator("en", null);

describe("reveal callouts", () => {
  it("follow the Dota kill-streak ladder", () => {
    expect(revealCallout({ correct: true, timedOut: false, firstBlood: true, streak: 1 })).toBe("First Blood");
    expect(revealCallout({ correct: true, timedOut: false, firstBlood: false, streak: 2 })).toBe("Correct");
    expect(revealCallout({ correct: true, timedOut: false, firstBlood: false, streak: 3 })).toBe("Killing Spree");
    expect(revealCallout({ correct: true, timedOut: false, firstBlood: false, streak: 5 })).toBe("Mega Kill");
    expect(revealCallout({ correct: true, timedOut: false, firstBlood: false, streak: 9 })).toBe("Godlike");
    expect(revealCallout({ correct: false, timedOut: false, firstBlood: false, streak: 0 })).toBe("Incorrect");
    expect(revealCallout({ correct: false, timedOut: true, firstBlood: false, streak: 0 })).toBe("Time expired");
  });

  it("read the same in English as their ids", () => {
    for (const callout of ["Correct", "Incorrect", "Time expired"]) expect(t(revealCalloutKey(callout))).toBe(callout);
  });

  it("build kill-feed sentences from the client strings", () => {
    expect(streakBannerParts("Unstoppable", "", t).accent).toBe("unstoppable");
    expect(streakBannerParts("Killing Spree", "", t).before).toBe("You are on a ");
    expect(streakBannerParts("Beyond Godlike", "", t)).toEqual({
      before: "You are beyond ",
      accent: "GODLIKE, someone kill them!!",
      after: "",
    });
    expect(streakBannerParts("Mega Kill", "", t)).toEqual({
      before: "You are on a ",
      accent: "mega kill",
      after: " streak",
    });
    expect(streakBannerParts("Killing Spree", "Aui_2000", t).before).toBe("Aui_2000 is on a ");
    expect(streakBannerParts("First Blood", "Aui_2000", t).before).toBe("Aui_2000 drew ");
    expect(accuracyRate(3, 4)).toBe(75);
    expect(accuracyRate(0, 0)).toBe(0);
  });

  it("keep a Steam name with placeholder or replacement text as plain text", () => {
    expect(streakBannerParts("Dominating", "{accent} $& name", t)).toEqual({
      before: "{accent} $& name is ",
      accent: "dominating",
      after: "",
    });
    expect(streakBannerParts("Godlike", "{accent}", createTranslator("ru", ru))).toEqual({
      before: "У игрока {accent} ",
      accent: "GODLIKE",
      after: "",
    });
  });
});

describe("question clipboard guard", () => {
  it("blocks copying only while answering", () => {
    expect(shouldBlockQuestionClipboard("answering")).toBe(true);
    expect(shouldBlockQuestionClipboard("reveal")).toBe(false);
    expect(shouldBlockQuestionClipboard("lobby")).toBe(false);
    expect(shouldBlockQuestionClipboard("waiting")).toBe(false);
    let prevented = false;
    preventQuestionClipboard({ preventDefault: () => (prevented = true) });
    expect(prevented).toBe(true);
  });
});

describe("format previews", () => {
  it("cover every live game without leaking an answer", () => {
    const previews = formatPreviewsFromQuestions([...generatedQuestions, ...flashbackQuestions]);
    for (const game of LIVE_ROUND_GAMES) {
      expect(previews[game]).toBeDefined();
      expect(formatPreviewLeaksAnswer(previews[game])).toBe(false);
    }
    expect(formatPreviewLeaksAnswer({ id: "ability-owner:axe_culling_blade", prompt: "x" })).toBe(true);
    expect(formatPreviewLeaksAnswer({ prompt: "x", correctIndex: 1 })).toBe(true);
  });
});
