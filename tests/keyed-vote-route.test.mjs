import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const store = vi.hoisted(() => ({ record: vi.fn() }));

vi.mock("../src/lib/vote-store", () => ({ recordRoundOutcome: store.record }));
vi.mock("../src/lib/account-store", () => ({
  getUserBySession: async () => null,
  createAccountSession: vi.fn(),
  deleteAccountSession: vi.fn(),
}));
vi.mock("../src/lib/alpha-store", () => ({ alphaSessionKey: vi.fn() }));
vi.mock("../src/lib/server-diagnostics", () => ({
  logServerError: (_name, error) => {
    throw error;
  },
}));

import { POST as vote } from "../src/app/api/votes/route.ts";
import { PUBLIC_ARCADE_MODE } from "../src/lib/arcade-games.mjs";
import { GAME_CATALOGS } from "../src/lib/game-catalogs";
import { isHeroPickerQuestion } from "../src/lib/hero-picker-catalog";
import { correctAnswerKey, keyedAnswerIndex } from "../src/lib/keyed-answer";
import { liveRoundForSettings } from "../src/lib/private-room-rounds";
import { parsePublicRoomSettings } from "../src/lib/public-rooms";

const origin = "https://arcade.example";
const settings = { gameId: "dota2", mode: PUBLIC_ARCADE_MODE, filter: "Mixed" };

function keyedRound() {
  const parsed = parsePublicRoomSettings(settings);
  for (let time = Date.UTC(2026, 0, 1); time < Date.UTC(2026, 0, 2); time += 5_000) {
    const live = liveRoundForSettings(parsed, time);
    if ("error" in live || live.round.phase !== "answering" || live.round.answerDeadline - time < 5_000) continue;
    const question = GAME_CATALOGS[live.room.gameId].questions.find((entry) => entry.id === live.round.questionId);
    if (question && isHeroPickerQuestion(question)) return { time, round: live.round, question };
  }
  throw new Error("No hero-picker round in the public schedule.");
}

function post(body) {
  return vote(
    new Request(new URL("/api/votes", origin), {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ ...settings, ...body }),
    }),
  );
}

const { time, round, question } = keyedRound();
const rightKey = correctAnswerKey(question);
const wrongKey = ["npc_dota_hero_axe", "npc_dota_hero_bane"].find((key) => key !== rightKey);
const decoyIndex = (keyedAnswerIndex(question, rightKey) + 1) % 4;

beforeEach(() => {
  vi.spyOn(Date, "now").mockReturnValue(time);
  vi.stubEnv("ARCADE_APP_URL", origin);
  store.record.mockReset().mockResolvedValue({ accepted: true, total: 1, playerVote: null });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("keyed answers in the vote route", () => {
  it("scores the opaque key against the private question and ignores the browser's index", async () => {
    const response = await post({
      roundId: round.id,
      voterId: "guest-keyed-right",
      answerIndex: decoyIndex,
      answerKey: rightKey,
    });
    expect(response.status).toBe(200);
    const [recorded] = store.record.mock.calls[0];
    expect(recorded).toMatchObject({ answerKey: rightKey, answerIndex: keyedAnswerIndex(question, rightKey) });
    expect(recorded.basePoints).toBeGreaterThan(0);
  });

  it("does not score a wrong key, whatever index the browser sends", async () => {
    const response = await post({
      roundId: round.id,
      voterId: "guest-keyed-wrong",
      answerIndex: keyedAnswerIndex(question, rightKey),
      answerKey: wrongKey,
    });
    expect(response.status).toBe(200);
    const [recorded] = store.record.mock.calls[0];
    expect(recorded).toMatchObject({ answerKey: wrongKey, basePoints: 0 });
  });

  it("rejects a keyed round answered by index alone", async () => {
    const response = await post({ roundId: round.id, voterId: "guest-keyed-index", answerIndex: 0 });
    expect(response.status).toBe(400);
    expect(store.record).not.toHaveBeenCalled();
  });
});
