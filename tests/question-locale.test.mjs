import { describe, expect, it } from "vitest";
import russian from "../src/data/i18n/questions.ru.json" with { type: "json" };
import { GAME_CATALOGS } from "../src/lib/game-catalogs";
import { correctAnswerKey, isQuestionAnswerCorrect } from "../src/lib/keyed-answer";
import { localizeQuestion } from "../src/lib/question-locale";

const TEXT_KEYS = new Set([
  "eyebrow",
  "prompt",
  "explanation",
  "detail",
  "hint",
  "alt",
  "effect",
  "name",
  "context",
  "caption",
  "label",
]);
const TEXT_LISTS = new Set(["answers", "quoteHints"]);
const questions = GAME_CATALOGS.dota2.questions;

function identityDifferences(original, localized, path = "", key = "") {
  if (typeof original === "string" && typeof localized === "string") {
    return original === localized || TEXT_KEYS.has(key) || TEXT_LISTS.has(key) ? [] : [path];
  }
  if (Array.isArray(original)) {
    if (!Array.isArray(localized) || localized.length !== original.length) return [path];
    return original.flatMap((entry, index) =>
      identityDifferences(entry, localized[index], `${path}[${index}]`, TEXT_LISTS.has(key) ? key : ""),
    );
  }
  if (original && typeof original === "object") {
    if (!localized || typeof localized !== "object") return [path];
    const keys = new Set([...Object.keys(original), ...Object.keys(localized)]);
    return [...keys].flatMap((child) =>
      identityDifferences(original[child], localized[child], `${path}.${child}`, child),
    );
  }
  return Object.is(original, localized) ? [] : [path];
}

describe("localized questions", () => {
  it("translates most of the catalog", () => {
    const changed = questions.filter((question) => localizeQuestion(question, "ru") !== question);
    expect(changed.length).toBeGreaterThan(questions.length / 2);
  });

  it("keeps identity, structure and every non-text value", () => {
    const differences = questions.flatMap((question) =>
      identityDifferences(question, localizeQuestion(question, "ru")).map((path) => `${question.id}${path}`),
    );
    expect(differences).toEqual([]);
  });

  it("keeps the right answer and the order of the answers", () => {
    const wrong = [];
    for (const question of questions) {
      const localized = localizeQuestion(question, "ru");
      if (correctAnswerKey(localized) !== correctAnswerKey(question)) wrong.push(`${question.id}: answer key`);
      const key = correctAnswerKey(question) ?? undefined;
      if (!isQuestionAnswerCorrect(localized, question.correctIndex, key)) wrong.push(`${question.id}: right answer`);
      question.answers.forEach((answer, index) => {
        const expected = russian[question.id]?.answers?.[index] ?? answer;
        if (localized.answers[index] !== expected) wrong.push(`${question.id}: answer ${index}`);
      });
    }
    expect(wrong).toEqual([]);
  });

  it("returns the catalog question itself in English", () => {
    for (const question of questions.slice(0, 50)) expect(localizeQuestion(question, "en")).toBe(question);
  });
});
