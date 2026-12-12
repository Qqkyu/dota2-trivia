import { describe, expect, it } from "vitest";
import {
  dailyMediaRound,
  dailyPoolSizes,
  dailyQuestion,
  dailyRoundPayload,
  gradeDailyAnswer,
} from "../src/lib/daily-deck";
import { DAILY_SLOTS, dailyRoundId } from "../src/lib/daily.mjs";
import { correctAnswerKey } from "../src/lib/keyed-answer";
import { flashbackYearAnswerKey, flashbackYearFromAnswerKey } from "../src/lib/flashback.mjs";
import { heroCorrectAnswerKey } from "../src/lib/hero-picker.mjs";
import { itemPickerCorrectAnswerKey } from "../src/lib/item-picker.mjs";

const labels = { hiddenHero: "Hidden hero", spellLink: "Spell Link" };
const token = (value) => new RegExp(`(^|[^a-z0-9_])${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9_]|$)`, "i");

function answerNames(question) {
  const hero = heroCorrectAnswerKey(question);
  const item = itemPickerCorrectAnswerKey(question);
  if (!hero && !item) return [];
  return [hero, hero?.replace(/^npc_dota_hero_/, ""), item, question.answers[question.correctIndex]].filter(Boolean);
}
const DAY = 1;
const NOW = Date.UTC(2026, 10, 27, 12);

describe("daily deck", () => {
  it("has a pool for every slot, large enough for months without repeats", () => {
    const sizes = dailyPoolSizes();
    expect(sizes).toHaveLength(DAILY_SLOTS.length);
    for (const size of sizes) expect(size).toBeGreaterThanOrEqual(90);
  });

  it("repeats a slot's question only after its whole pool has been used", () => {
    const sizes = dailyPoolSizes();
    DAILY_SLOTS.forEach((game, slot) => {
      if (game === "estimate") return;
      const ids = Array.from({ length: sizes[slot] }, (_, index) => dailyQuestion(index + 1, slot).id);
      expect(new Set(ids).size).toBe(sizes[slot]);
      expect(dailyQuestion(sizes[slot] + 1, slot).id).toBe(ids[0]);
    });
  });

  it("gives everyone the same set on the same day and a new set the next day", () => {
    const first = DAILY_SLOTS.map((_, slot) => dailyQuestion(DAY, slot)?.id ?? null);
    expect(DAILY_SLOTS.map((_, slot) => dailyQuestion(DAY, slot)?.id ?? null)).toEqual(first);
    const second = DAILY_SLOTS.map((_, slot) => dailyQuestion(DAY + 1, slot)?.id ?? null);
    expect(second.slice(0, 5)).not.toEqual(first.slice(0, 5));
  });

  it("serves rounds whose ID names only the day and slot, with no answer before the guess", () => {
    const leaks = [];
    for (let day = 1; day <= 120; day += 1) {
      for (let slot = 0; slot < DAILY_SLOTS.length; slot += 1) {
        const answer = dailyRoundPayload(day, slot, 1, "en", labels, true, NOW);
        const question = dailyQuestion(day, slot);
        const secrets = question
          ? [question.id, question.explanation, ...answerNames(question)]
          : [answer.estimate.reveal.label, String(answer.estimate.reveal.value)];
        for (const stage of [1, 2, 3]) {
          const round = dailyRoundPayload(day, slot, stage, "en", labels, false, NOW);
          const shown = question ? round.question : { ...round.estimate, slider: undefined };
          if (question && round.question.id !== dailyRoundId(day, slot)) leaks.push(`${day}/${slot}: round id`);
          if (shown.reveal !== null) leaks.push(`${day}/${slot}/${stage}: reveal data`);
          const text = JSON.stringify(shown);
          for (const secret of secrets) {
            if (secret && token(secret).test(text)) leaks.push(`${day}/${slot}/${stage}: names ${secret}`);
          }
        }
      }
    }
    expect(leaks).toEqual([]);
  });

  it("serves art only from this site in every daily round", () => {
    const valveArt = [];
    for (let day = 1; day <= 30; day += 1) {
      for (let slot = 0; slot < DAILY_SLOTS.length; slot += 1) {
        for (const revealed of [false, true]) {
          const text = JSON.stringify(dailyRoundPayload(day, slot, 3, "en", labels, revealed, NOW));
          if (/https?:\/\/[^"]*(?:steamstatic\.com|akamaihd\.net)/.test(text)) valveArt.push(`${day}/${slot}`);
        }
      }
    }
    expect(valveArt).toEqual([]);
  });

  it("opens clues only up to the stage the player asked for", () => {
    const quote = DAILY_SLOTS.indexOf("quote-hunt");
    expect(dailyRoundPayload(DAY, quote, 1, "en", labels, false, NOW).question.quoteHints).toEqual([]);
    expect(dailyRoundPayload(DAY, quote, 3, "en", labels, false, NOW).question.quoteHints).toHaveLength(2);
    const fog = dailyRoundPayload(DAY, 0, 2, "en", labels, false, NOW).question.image.src;
    expect(fog).toContain("stage=2");
    expect(fog).toContain(encodeURIComponent(dailyRoundId(DAY, 0)));
  });

  it("scores a right answer by the clue it came after, and a wrong one as zero", () => {
    const fogged = dailyQuestion(DAY, 0);
    const key = correctAnswerKey(fogged);
    expect(gradeDailyAnswer(DAY, 0, 1, { answerKey: key }, NOW)).toEqual({ points: 3, correct: true });
    expect(gradeDailyAnswer(DAY, 0, 3, { answerKey: key }, NOW)).toEqual({ points: 1, correct: true });
    expect(gradeDailyAnswer(DAY, 0, 1, { answerKey: "npc_dota_hero_not_a_hero" }, NOW)).toEqual({
      points: 0,
      correct: false,
    });
    expect(gradeDailyAnswer(DAY, 0, 1, {}, NOW)).toBeNull();
  });

  it("offers a full-score slider position for every estimate and rejects guesses beyond the slider", () => {
    const slot = DAILY_SLOTS.indexOf("estimate");
    const size = dailyPoolSizes()[slot];
    const unreachable = [];
    for (let day = 1; day <= size; day += 1) {
      const { estimate } = dailyRoundPayload(day, slot, 1, "en", labels, false, NOW);
      const { min, max, step } = estimate.slider;
      const grade = (value) => gradeDailyAnswer(day, slot, 1, { value }, NOW);
      const positions = Array.from({ length: Math.floor((max - min) / step) + 1 }, (_, index) => min + index * step);
      if (!positions.some((value) => grade(value)?.points === 3)) unreachable.push(estimate.subject.name);
      expect(grade(max + 1)).toBeNull();
    }
    expect(unreachable).toEqual([]);
  });

  it("scores Flashback years by closeness", () => {
    for (let day = 1; day < 60; day += 1) {
      const question = dailyQuestion(day, DAILY_SLOTS.indexOf("flashback"));
      if (question.flashback?.family !== "year") continue;
      const year = flashbackYearFromAnswerKey(correctAnswerKey(question));
      const slot = DAILY_SLOTS.indexOf("flashback");
      expect(gradeDailyAnswer(day, slot, 1, { answerKey: flashbackYearAnswerKey(year) }, NOW).points).toBe(3);
      expect(gradeDailyAnswer(day, slot, 1, { answerKey: flashbackYearAnswerKey(year - 1) }, NOW).points).toBe(2);
      return;
    }
    throw new Error("No Flashback year round in the first 60 dailies.");
  });

  it("serves media only for a daily that is open", () => {
    expect(dailyMediaRound(dailyRoundId(DAY, 0), "2", NOW)).toMatchObject({ day: DAY, slot: 0, stage: 2 });
    expect(dailyMediaRound(dailyRoundId(DAY, 0), "9", NOW).stage).toBe(3);
    expect(dailyMediaRound(dailyRoundId(40, 0), "1", NOW)).toBeNull();
    expect(dailyMediaRound(dailyRoundId(DAY, 5), "1", NOW)).toBeNull();
  });
});
