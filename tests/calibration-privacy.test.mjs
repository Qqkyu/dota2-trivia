import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ stats: [], reviews: [], user: null }));

vi.mock("../src/lib/vote-store", () => ({
  getQuestionStats: async () => store.stats,
  getQuestionReviews: async () => store.reviews,
  setQuestionReview: async () => undefined,
}));
vi.mock("../src/lib/auth-session", () => ({
  sessionUserForRequest: async () => store.user,
  isSameOriginMutation: () => true,
}));

import { GET } from "../src/app/api/calibration/route.ts";
import { DEFAULT_GAME_ID, GAME_CATALOGS } from "../src/lib/game-catalogs.ts";
import { questionCalibrationRevision } from "../src/lib/question-revision.mjs";

const REVIEWER = "76561198000000042";
const questions = GAME_CATALOGS[DEFAULT_GAME_ID].questions.filter((question) => question.difficulty === 2).slice(0, 3);

function counts(question, rightAnswers, total) {
  const wrong = (question.correctIndex + 1) % 4;
  const result = [0, 0, 0, 0];
  result[question.correctIndex] = rightAnswers;
  result[wrong] = total - rightAnswers;
  return result;
}

function stats(question, rightAnswers, total = 40) {
  return {
    gameId: DEFAULT_GAME_ID,
    contentVersion: GAME_CATALOGS[DEFAULT_GAME_ID].contentVersion,
    questionId: question.id,
    counts: counts(question, rightAnswers, total),
    total,
    correctIndex: question.correctIndex,
    reports: { incorrect: 0, outdated: 0, ambiguous: 0, unclear: 0 },
    updatedAt: 1_000,
  };
}

function review(question, signalStatusAtReview) {
  return {
    gameId: DEFAULT_GAME_ID,
    questionId: question.id,
    questionRevision: questionCalibrationRevision(question),
    state: "reviewed",
    reportTotalAtReview: 0,
    signalStatusAtReview,
    updatedAt: 2_000,
  };
}

const worlds = {
  easyFirst: {
    stats: [stats(questions[0], 40), stats(questions[1], 0), stats(questions[2], 40)],
    reviews: [review(questions[2], "too-easy")],
  },
  hardFirst: {
    stats: [stats(questions[0], 25), stats(questions[1], 40), stats(questions[2], 40)],
    reviews: [review(questions[2], "on-target")],
  },
};

async function read(world, user = null) {
  Object.assign(store, worlds[world], { user });
  globalThis.__queueArcadeCalibrationSnapshots?.clear();
  globalThis.__queueArcadeRateLimits?.clear();
  const response = await GET(new Request(`https://arcade.example/api/calibration?gameId=${DEFAULT_GAME_ID}`));
  expect(response.status).toBe(200);
  const { generatedAt, ...snapshot } = await response.json();
  expect(generatedAt).toEqual(expect.any(Number));
  return snapshot;
}

beforeEach(() => {
  vi.stubEnv("ARCADE_REVIEWER_STEAM_IDS", REVIEWER);
  vi.stubEnv("ARCADE_TRUST_PROXY", "none");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("public calibration", () => {
  it("is the same whichever answers were right", async () => {
    expect(questions).toHaveLength(3);
    const reviewerViews = [
      await read("easyFirst", { steamId: REVIEWER }),
      await read("hardFirst", { steamId: REVIEWER }),
    ];
    expect(reviewerViews[0]).not.toEqual(reviewerViews[1]);

    expect(await read("easyFirst")).toEqual(await read("hardFirst"));
  });

  it("names no Spell Link ability", async () => {
    const reviewer = await read("easyFirst", { steamId: REVIEWER });
    const spellLinks = (view) => view.records.filter((record) => record.kind === "spell-owner");
    expect(spellLinks(reviewer).some((record) => record.eyebrow !== "Spell Link")).toBe(true);

    const eyebrows = new Set(spellLinks(await read("easyFirst")).map((record) => record.eyebrow));
    expect([...eyebrows]).toEqual(["Spell Link"]);
  });

  it("omits unused recommendation strings from calibration signals", async () => {
    const reviewer = await read("easyFirst", { steamId: REVIEWER });
    const guest = await read("easyFirst");
    expect(reviewer.records.every((record) => !("recommendation" in record.signal))).toBe(true);
    expect(guest.records.every((record) => !("recommendation" in record.signal))).toBe(true);
  });
});
