import { afterEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ reads: [] }));

vi.mock("../src/lib/vote-store", () => ({
  getQuestionStats: () =>
    new Promise((resolve) => {
      store.reads.push(resolve);
    }),
}));
vi.mock("../src/lib/server-diagnostics", () => ({ logServerError: vi.fn() }));

import { roundTypeAccuracy } from "../src/lib/community-stats.ts";
import { DEFAULT_GAME_ID, GAME_CATALOGS } from "../src/lib/game-catalogs";
import { gameForQuestion } from "../src/lib/trivia";

const question = GAME_CATALOGS[DEFAULT_GAME_ID].questions[0];
const game = gameForQuestion(question);
const REFRESH_MS = 60_000;
let clock = Date.UTC(2026, 0, 1);

function statsRow(correct, wrong) {
  const counts = [0, 0, 0, 0];
  counts[question.correctIndex] = correct;
  counts[(question.correctIndex + 1) % 4] = wrong;
  return [{ questionId: question.id, counts }];
}

async function settleRead(rows) {
  store.reads.shift()(rows);
  await new Promise((resolve) => setTimeout(resolve, 0));
}

afterEach(() => {
  vi.unstubAllEnvs();
  clock += 10 * REFRESH_MS;
});

describe("community stats", () => {
  it("answers from the last result and never waits on the database", async () => {
    expect(roundTypeAccuracy(game, clock)).toBeNull();
    await settleRead(statsRow(15, 5));
    expect(roundTypeAccuracy(game, clock + 1)).toEqual({ share: 75, total: 20 });

    expect(roundTypeAccuracy(game, clock + REFRESH_MS)).toEqual({ share: 75, total: 20 });
    await settleRead(statsRow(10, 30));
    expect(roundTypeAccuracy(game, clock + REFRESH_MS + 1)).toEqual({ share: 25, total: 40 });
  });

  it("hides the numbers when ARCADE_COMMUNITY_STATS=off", async () => {
    roundTypeAccuracy(game, clock);
    await settleRead(statsRow(15, 5));
    expect(roundTypeAccuracy(game, clock + 1)).toEqual({ share: 75, total: 20 });
    vi.stubEnv("ARCADE_COMMUNITY_STATS", "off");
    expect(roundTypeAccuracy(game, clock + 2)).toBeNull();
  });
});
