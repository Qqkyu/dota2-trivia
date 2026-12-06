#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { heroCorrectAnswerKey } from "../src/lib/hero-picker.mjs";
import { publicQuestionForRound } from "../src/lib/public-question.mjs";
import { questionPresentationRevision } from "../src/lib/question-revision.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [questions, heroCatalog] = await Promise.all([
  readFile(join(root, "src", "data", "questions.generated.json"), "utf8").then(JSON.parse),
  readFile(join(root, "src", "data", "hero-picker.json"), "utf8").then(JSON.parse),
]);
const failures = [];
const fogQuestions = questions.filter((question) => question.kind === "fogged-hero");
const expectedHeroKeys = (heroCatalog.groups ?? []).flatMap((group) => (group.heroes ?? []).map((hero) => hero.key));
const heroesByKey = new Map(
  (heroCatalog.groups ?? []).flatMap((group) => (group.heroes ?? []).map((hero) => [hero.key, hero])),
);
const fogHeroKeys = fogQuestions.map(heroCorrectAnswerKey);
const fogHeroKeySet = new Set(fogHeroKeys);
if (
  fogQuestions.length !== expectedHeroKeys.length ||
  fogHeroKeySet.size !== expectedHeroKeys.length ||
  expectedHeroKeys.some((heroKey) => !fogHeroKeySet.has(heroKey))
) {
  failures.push(
    `Fogged Vision must cover every enabled hero exactly once (found ${fogQuestions.length}/${expectedHeroKeys.length}).`,
  );
}
if (fogQuestions.some((question) => questionPresentationRevision(question) !== "fog-veteran-curve-1")) {
  failures.push("Fogged Vision questions lost their approved presentation revision.");
}
for (const question of fogQuestions) {
  const hero = heroesByKey.get(heroCorrectAnswerKey(question));
  if (
    !hero ||
    question.answers?.[question.correctIndex] !== hero.name ||
    question.image?.alt !== `${hero.name} hero portrait` ||
    question.explanation !== `${hero.name} was hiding behind the fog.`
  ) {
    failures.push(`${question.id}: Fogged Vision hero naming drifted from the audited picker.`);
  }
}

const sampleFog = fogQuestions[0];
if (sampleFog) {
  const heroKey = heroCorrectAnswerKey(sampleFog);
  const answering = publicQuestionForRound(
    sampleFog,
    {
      id: "fog-check",
      phase: "answering",
      game: "fogged-vision",
      answerDeadline: 16_000,
      answerDuration: 15_000,
    },
    1_000,
  );
  const reveal = publicQuestionForRound(
    sampleFog,
    {
      id: "fog-check",
      phase: "reveal",
      game: "fogged-vision",
      answerDeadline: 1,
      answerDuration: 15_000,
    },
    16_000,
  );
  const answeringBlob = JSON.stringify(answering);
  if (
    answering.image?.src !== "/api/round-image?roundId=fog-check&stage=1" ||
    answering.image?.alt !== "Hidden hero" ||
    answeringBlob.includes(heroKey) ||
    answeringBlob.includes(sampleFog.image.src)
  ) {
    failures.push("Fogged Vision answering still names the hidden hero in the public image.");
  }
  if (reveal.image?.src !== sampleFog.image.src) {
    failures.push("Fogged Vision reveal no longer restores the hero portrait.");
  }
}

if (failures.length) throw new Error(failures.join("\n"));

console.log(
  `Validated all ${fogQuestions.length} enabled heroes in Fogged Vision against the approved former-Veteran three-stage curve.`,
);
