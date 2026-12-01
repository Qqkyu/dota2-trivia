import { describe, expect, it } from "vitest";
import { flashbackYearCorrectAnswerKey } from "../src/lib/flashback.mjs";
import { GAME_CATALOGS } from "../src/lib/game-catalogs.ts";
import { heroCorrectAnswerKey } from "../src/lib/hero-picker.mjs";
import { itemPickerCorrectAnswerKey } from "../src/lib/item-picker.mjs";
import { publicQuestionForRound } from "../src/lib/public-question.ts";
import { gameForQuestion } from "../src/lib/trivia.ts";

const NOW = 100_000;
// The owner decides these in the linked issue. Each entry must still fail without it.
const KNOWN_GIVEAWAYS = new Map([
  ["aghanim-upgrade:doom_bringer:scepter at clue stage 3: names the answer Doom", "#77"],
]);
const questions = Object.values(GAME_CATALOGS).flatMap((catalog) => catalog.questions);

function answering(question, clueStage) {
  const round = {
    id: "round-under-test",
    game: gameForQuestion(question),
    phase: "answering",
    answerDeadline: NOW + 10_000,
    answerDuration: 15_000,
    ...(clueStage ? { clueStage } : {}),
  };
  return publicQuestionForRound(question, round, NOW);
}

const token = (value) => new RegExp(`(^|[^a-z0-9_])${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9_]|$)`, "i");
const numericSort = (keys) => [...keys].sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));

function answerNames(question) {
  const hero = heroCorrectAnswerKey(question);
  const item = itemPickerCorrectAnswerKey(question);
  if (!hero && !item) return [];
  return [hero, hero?.replace(/^npc_dota_hero_/, ""), item, question.answers[question.correctIndex]].filter(Boolean);
}

function leaks(question) {
  const found = [];
  for (const stage of [undefined, 1, 2, 3]) {
    const payload = answering(question, stage);
    const json = JSON.stringify(payload);
    const at = `${question.id} at clue stage ${stage ?? "timed"}`;

    if (payload.reveal !== null) found.push(`${at}: sends reveal data`);

    const otherIndex = (question.correctIndex + 1) % 4;
    if (JSON.stringify(answering({ ...question, correctIndex: otherIndex }, stage)) !== json) {
      found.push(`${at}: changes when the correct answer changes`);
    }

    for (const secret of answerNames(question)) {
      if (token(secret).test(json)) found.push(`${at}: names the answer ${secret}`);
    }
    const year = flashbackYearCorrectAnswerKey(question)?.match(/\d{4}/)?.[0];
    if (
      year &&
      token(year).test(
        JSON.stringify(payload, (key, value) => (key === "yearMin" || key === "yearMax" ? undefined : value)),
      )
    ) {
      found.push(`${at}: names the answer year ${year}`);
    }

    const cards = payload.valueOrder?.cards ?? payload.flashback?.cards;
    const order = question.valueOrder?.correctOrder ?? question.flashback?.correctOrder;
    if (cards && order) {
      if (payload.flashback?.cards?.some((card) => card.context)) found.push(`${at}: shows Flashback card years`);
      const keys = cards.map((card) => String(card.key));
      const sorted = numericSort(keys);
      if (
        keys.every((key) => /\d/.test(key)) &&
        [sorted, [...sorted].reverse()].some((s) => s.join() === order.join())
      ) {
        found.push(`${at}: card keys sort into the answer`);
      }
    }
  }
  return found;
}

describe("answering payload", () => {
  it("covers every catalog question", () => {
    expect(questions.length).toBeGreaterThan(1_000);
  });

  it("never reveals the answer, at any clue stage", () => {
    const found = questions.flatMap(leaks);
    expect(found.filter((leak) => !KNOWN_GIVEAWAYS.has(leak))).toEqual([]);
    expect([...KNOWN_GIVEAWAYS.keys()].filter((leak) => !found.includes(leak))).toEqual([]);
  });
});
