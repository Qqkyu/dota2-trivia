import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { roundScoreSummary } from "../src/lib/scoring.mjs";
import { RECOVERY_PARAM_MAX } from "../src/lib/round-recovery.mjs";
import { LIVE_ROUND_GAMES } from "../src/lib/arcade-games.mjs";
import {
  createPrivateRoom,
  getPrivateRoom,
  resetPrivateRoomsForTests,
  startPrivateRoom,
} from "../src/lib/private-rooms.mjs";

const store = vi.hoisted(() => ({ votes: [], gate: null, entered: null }));

vi.mock("../src/lib/account-store", () => ({
  getUserBySession: async () => null,
  createAccountSession: async () => {},
  deleteAccountSession: async () => {},
  withExistingAccount: async (_id, operation) => operation(),
  recordPlayerRound: async () => {},
}));

vi.mock("../src/lib/vote-store", () => {
  const crowd = async (roundId, roomId, voterId) => {
    const votes = store.votes.filter((vote) => vote.roundId === roundId && vote.roomId === roomId);
    const correct = votes.filter((vote) => vote.basePoints > 0);
    const own = votes.find((vote) => vote.voterId === voterId);
    return {
      counts: [0, 1, 2, 3].map((index) => votes.filter((vote) => vote.answerIndex === index).length),
      total: votes.length,
      keyCounts: [],
      playerVote: own ? { answerIndex: own.answerIndex, submittedAt: own.submittedAt } : null,
      scoreSummary: roundScoreSummary({
        correctCount: correct.length,
        total: votes.length,
        basePointsTotal: correct.reduce((sum, vote) => sum + vote.basePoints, 0),
        basePointsBest: Math.max(0, ...correct.map((vote) => vote.basePoints)),
        playerBasePoints: own?.basePoints ?? null,
      }),
    };
  };
  return {
    getRoundCrowd: vi.fn(crowd),
    getPlayerQuestionReport: async () => null,
    getQuestionStats: async () => [],
    recordRoundOutcome: async (input) => {
      store.entered?.();
      if (store.gate) await store.gate;
      store.votes.push(input);
      const result = await crowd(input.roundId, input.roomId, input.voterId);
      return { accepted: true, total: result.total, playerVote: result.playerVote };
    },
  };
});

import { getRoundCrowd } from "../src/lib/vote-store";
import { GAME_CATALOGS } from "../src/lib/game-catalogs";
import { correctAnswerKey, isKeyedAnswerQuestion } from "../src/lib/keyed-answer";
import { liveRoundAt } from "../src/lib/private-room-rounds";
import { GET as readRounds } from "../src/app/api/rounds/route.ts";
import { POST as postVote } from "../src/app/api/votes/route.ts";

const origin = "https://arcade.example";
const code = "SETTLE";
const hostId = "guest-route-host";
const createdAt = 1_000_000;
let now = createdAt;

function party() {
  const record = getPrivateRoom(code, now);
  const cycle = 22_000;
  return {
    record,
    roundId: (number) => `${record.roomId}:round:${number}:${record.startedAt}`,
    roundStart: (number) => record.startedAt + number * cycle,
  };
}

function read(playerId = hostId, pending = "", privateCode = code) {
  const query = new URLSearchParams({ gameId: "dota2", privateCode, playerId, pendingRoundIds: pending });
  return readRounds(new NextRequest(`${origin}/api/rounds?${query}`));
}

function vote(body) {
  return postVote(
    new NextRequest(`${origin}/api/votes`, {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ gameId: "dota2", privateCode: code, voterId: hostId, ...body }),
    }),
  );
}

function correctAnswer(questionId) {
  const question = GAME_CATALOGS.dota2.questions.find((candidate) => candidate.id === questionId);
  return isKeyedAnswerQuestion(question)
    ? { answerKey: correctAnswerKey(question) }
    : { answerIndex: question.correctIndex };
}

beforeEach(() => {
  vi.stubEnv("ARCADE_APP_URL", origin);
  vi.stubEnv("ARCADE_COMMUNITY_STATS", "off");
  vi.spyOn(Date, "now").mockImplementation(() => now);
  store.votes = [];
  store.gate = null;
  store.entered = null;
  vi.mocked(getRoundCrowd).mockClear();
  resetPrivateRoomsForTests();
  now = createdAt;
  createPrivateRoom({
    hostId,
    gameId: "dota2",
    contentVersion: GAME_CATALOGS.dota2.contentVersion,
    code,
    games: ["trivia"],
    now,
  });
  expect(startPrivateRoom(code, hostId, now).ok).toBe(true);
});

afterEach(() => {
  resetPrivateRoomsForTests();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("private rounds through the real routes", () => {
  it("requires a roster member before reading private votes", async () => {
    now = party().roundStart(1) + 1_000;
    const response = await read("guest-stranger-player");
    expect(response.status).toBe(403);
    expect(getRoundCrowd).not.toHaveBeenCalled();
  });

  it("refuses a vote from a player outside the roster", async () => {
    now = party().roundStart(0) + 1_000;
    const round = (await (await read()).json()).round;
    const response = await vote({ voterId: "guest-stranger-player", roundId: round.id, answerIndex: 0 });
    expect(response.status).toBe(403);
    expect(store.votes).toEqual([]);
  });

  it("recovers a vote that commits after a concurrent read past the deadline", async () => {
    now = party().roundStart(0) + 1_000;
    const first = (await (await read()).json()).round;
    expect(first.id).toBe(party().roundId(0));
    const answer = correctAnswer(liveRoundAt({ gameId: "dota2", privateCode: code }, 0, now).questionId);

    let release;
    store.gate = new Promise((resolve) => {
      release = resolve;
    });
    const entered = new Promise((resolve) => {
      store.entered = resolve;
    });
    now = first.answerDeadline + 700;
    const pending = vote({ roundId: first.id, ...answer });
    await entered;
    now = first.answerDeadline + 850;
    expect((await read()).status).toBe(200);
    release();
    expect(await (await pending).json()).toMatchObject({ accepted: true });

    now = first.revealDeadline + 100;
    const payload = await (await read()).json();
    const result = payload.previousResults.find((entry) => entry.roundId === first.id);
    expect(result).toMatchObject({ correct: true, game: "trivia" });
    expect(result.points).toBeGreaterThan(0);
    expect(getPrivateRoom(code, now).players[0].score).toBe(result.points);
  });

  it("recovers all 24 long IDs and never queries other-room or future recovery votes", async () => {
    const room = party();
    now = room.roundStart(30) + 1_000;
    const ids = Array.from({ length: 24 }, (_, number) => room.roundId(number));
    expect(ids.join(",").length).toBeGreaterThan(4_000);
    expect((await read(hostId, ids.join(","))).status).toBe(200);
    const queried = vi.mocked(getRoundCrowd).mock.calls.map((call) => call[0]);
    for (const id of ids) expect(queried).toContain(id);

    vi.mocked(getRoundCrowd).mockClear();
    const forbidden = [room.roundId(31), ids[0].replace(code, "OTHER"), `${ids[0]}:extra`];
    expect((await read(hostId, forbidden.join(","))).status).toBe(200);
    expect(vi.mocked(getRoundCrowd).mock.calls.map((call) => call[0])).toEqual([room.roundId(30), room.roundId(29)]);
    expect((await read(hostId, "x".repeat(RECOVERY_PARAM_MAX + 1))).status).toBe(200);
  });

  it("serves Valve art only through the first-party art route", async () => {
    createPrivateRoom({
      hostId,
      gameId: "dota2",
      contentVersion: GAME_CATALOGS.dota2.contentVersion,
      code: "ARTCHECK",
      games: [...LIVE_ROUND_GAMES],
      now,
    });
    expect(startPrivateRoom("ARTCHECK", hostId, now).ok).toBe(true);
    const startedAt = getPrivateRoom("ARTCHECK", now).startedAt;
    let firstPartyArt = 0;
    for (let number = 0; number < 24; number += 1) {
      for (const offset of [1_000, 16_000]) {
        now = startedAt + number * 22_000 + offset;
        const body = await (await read(hostId, "", "ARTCHECK")).text();
        expect(body).not.toMatch(/(?:https?:)?\/\/[^"]*(?:steamstatic|steamcdn|akamaihd)/);
        firstPartyArt += body.split('"/api/art/').length - 1;
      }
    }
    expect(firstPartyArt).toBeGreaterThan(0);
  });

  it("marks live round snapshots as uncacheable", async () => {
    now = party().roundStart(0) + 1_000;
    const response = await read(hostId);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
});
