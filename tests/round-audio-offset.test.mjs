import { afterEach, describe, expect, it, vi } from "vitest";
import * as cache from "../src/lib/round-audio-cache.mjs";

const fixture = vi.hoisted(() => ({ question: null, round: null, daily: null, original: null }));

vi.mock("../src/lib/api-protection", () => ({
  rateLimitRequest: () => null,
  requestPlayerIdentity: () => "fixture-player",
}));
vi.mock("../src/lib/game-catalogs", () => ({
  GAME_CATALOGS: {
    dota2: {
      get questions() {
        return [fixture.question];
      },
    },
  },
  isGameId: (id) => id === "dota2",
}));
vi.mock("../src/lib/private-room-rounds", () => ({
  liveRoundForSettings: () => ({ round: fixture.round, room: { gameId: "dota2" } }),
  liveRoundAt: () => ({ ...fixture.round, id: "next-round" }),
}));
vi.mock("../src/lib/private-media-access", () => ({ privateMediaAccessResponse: async () => null }));
vi.mock("../src/lib/public-rooms", () => ({ parsePublicRoomSettings: () => ({ gameId: "dota2" }) }));
vi.mock("../src/lib/server-diagnostics", () => ({ logServerError: () => {} }));
vi.mock("../src/lib/daily-deck", () => ({
  dailyMediaRound: (roundId, stage) =>
    fixture.daily && roundId === fixture.daily.roundId
      ? { ...fixture.daily, question: fixture.question, stage: Number(stage ?? 3) }
      : null,
}));
vi.mock("../src/lib/round-audio-cache.mjs", async (original) => ({
  ...(await original()),
  warmRoundAudio: async () => fixture.original,
  cachedRoundAudio: async () => fixture.original,
}));

import { GET, HEAD } from "../src/app/api/round-audio/route.ts";

const SAMPLE_RATE = 1_000;
const AUDIBLE = 5_000;

// One second of mono 16-bit PCM at 1 kHz: silent until 0.6 s, audible after.
function wav() {
  const bytes = Buffer.alloc(44 + 2_000);
  bytes.write("RIFF", 0);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(SAMPLE_RATE, 24);
  bytes.writeUInt32LE(SAMPLE_RATE * 2, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(2_000, 40);
  for (let frame = 600; frame < 1_000; frame += 1) bytes.writeInt16LE(AUDIBLE, 44 + frame * 2);
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length);
}

function setup({ offset = 0.6, game = "soundcheck", phase = "answering", daily = null } = {}) {
  fixture.original = { bytes: wav(), contentType: "audio/wav" };
  fixture.question = {
    id: "fixture",
    audio: { src: `test:${crypto.randomUUID()}` },
    ...(game === "soundcheck" ? { soundcheck: { clips: [{ duration: 1, startSeconds: offset }] } } : {}),
  };
  fixture.round = {
    id: "dota2:fixture:round:0",
    number: 0,
    questionId: "fixture",
    game,
    phase,
    answerDuration: 15_000,
    answerDeadline: 15_000,
    revealDeadline: 22_000,
  };
  fixture.daily = daily;
  return (extra = "", headers = {}) =>
    new Request(`http://test/api/round-audio?roundId=${daily?.roundId ?? fixture.round.id}${extra}`, { headers });
}

const dataBytes = async (response) => Buffer.from(await response.arrayBuffer()).readUInt32LE(40);
// One 16-bit frame of rounding is allowed: the cutter rounds the cut length up.
const aboutMs = (ms) => ({
  asymmetricMatch: (bytes) => bytes >= ms * 2 && bytes <= ms * 2 + 2,
  toString: () => `${ms} ms of audio`,
});

afterEach(() => vi.restoreAllMocks());

describe("round audio during answering", () => {
  // The audible part is 0.4 s. Stage 1 may play 40 ms, stage 2 80 ms, stage 3 all of it.
  it.each([
    [1_000, 80],
    [6_000, 160],
    [9_000, 800],
  ])("at %s ms serves %s bytes, from the first audible sample", async (now, bytes) => {
    vi.spyOn(Date, "now").mockReturnValue(now);
    const request = setup();
    const response = await GET(request("&startSeconds=0&stage=3", { Range: "bytes=0-1" }));
    expect(response.status).toBe(200);
    const body = Buffer.from(await response.arrayBuffer());
    expect(body.readInt16LE(44)).toBe(AUDIBLE);
    expect(body.readUInt32LE(40)).toEqual(aboutMs(bytes / 2));
  });

  it("cuts a daily clip by the clue the player opened, not by the clock", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1_000);
    const daily = { roundId: "dota2:daily:3:1", day: 3, slot: 1, game: "soundcheck" };
    for (const [stage, bytes] of [
      [1, 80],
      [2, 160],
      [3, 800],
    ]) {
      const request = setup({ daily });
      expect(await dataBytes(await GET(request(`&stage=${stage}`)))).toEqual(aboutMs(bytes / 2));
    }
  });

  it("serves the full Echo Hunt line at its final stage", async () => {
    vi.spyOn(Date, "now").mockReturnValue(9_000);
    const request = setup({ game: "echo-hunt" });
    const response = await GET(request());
    expect(Buffer.from(await response.arrayBuffer())).toEqual(Buffer.from(fixture.original.bytes));
  });

  it("refuses bad clip metadata instead of serving the untrimmed source", async () => {
    const request = setup({ offset: 1, phase: "reveal" });
    expect((await GET(request())).status).toBe(502);
    expect((await HEAD(request())).status).toBe(502);
  });
});

describe("round audio caching", () => {
  it.each(["answering", "reveal"])("keeps %s audio out of shared caches", async (phase) => {
    const request = setup({ phase });
    for (const response of [await GET(request()), await GET(request("", { Range: "bytes=44-45" }))]) {
      expect(response.status).toBeLessThan(300);
      expect(response.headers.get("cache-control")).toBe("private, max-age=60");
    }
  });
});

describe("round audio after the reveal", () => {
  it("applies byte ranges to the trimmed clip, and HEAD warms it with an empty 204", async () => {
    const request = setup({ phase: "reveal" });
    const response = await GET(request("", { Range: "bytes=44-45" }));
    expect(response.status).toBe(206);
    expect(response.headers.get("content-range")).toBe("bytes 44-45/844");
    expect(Buffer.from(await response.arrayBuffer()).readInt16LE(0)).toBe(AUDIBLE);
    const warm = await HEAD(request());
    expect(warm.status).toBe(204);
    expect(await warm.text()).toBe("");
  });

  it("does not reuse a cut made at a different start offset", async () => {
    const source = `cache-offset:${crypto.randomUUID()}`;
    const first = await cache.cachedAudioCut(source, 0.12, "audio/wav", async () => new Uint8Array([1]).buffer, 0);
    const second = await cache.cachedAudioCut(source, 0.12, "audio/wav", async () => new Uint8Array([2]).buffer, 0.6);
    expect(new Uint8Array(first.bytes)[0]).toBe(1);
    expect(new Uint8Array(second.bytes)[0]).toBe(2);
  });
});
