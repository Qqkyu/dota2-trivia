import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchRoomSnapshot, keepsClosedRoundReveal, postVote } from "../src/components/arcade/room-client.ts";
import { guestPendingRoundIds } from "../src/lib/guest-accuracy.mjs";

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}

function snapshot(roomId, number, serverNow) {
  const startedAt = 1_000_000 + number * 22_000;
  return {
    room: { id: roomId },
    round: { id: `${roomId}:round:${number}:1000000`, number, answerDeadline: startedAt + 15_000 },
    serverNow,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("room snapshot request", () => {
  it("asks the browser to load the snapshot ahead of round images", async () => {
    const fetch = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetch);
    await fetchRoomSnapshot("gameId=dota2");
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("/api/rounds?gameId=dota2");
    expect(init).toMatchObject({ priority: "high", cache: "no-store" });
  });
});

describe("vote request", () => {
  it("stores recovery metadata before the vote leaves the browser", async () => {
    const storage = memoryStorage();
    const scope = { playerId: "guest-player-1", roomId: "dota2:v1:public" };
    const roundId = `${scope.roomId}:round:4:1000000`;
    let pendingAtSend = null;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url, init) => {
        pendingAtSend = guestPendingRoundIds(storage, scope);
        expect(JSON.parse(init.body)).toMatchObject({ roundId, answerKey: "npc_dota_hero_axe" });
        throw new TypeError("Network down after the server committed.");
      }),
    );
    await expect(
      postVote(storage, scope, { roundId, answerIndex: 0, answerKey: "npc_dota_hero_axe" }),
    ).rejects.toThrow();
    expect(pendingAtSend).toEqual([roundId]);
    expect(guestPendingRoundIds(storage, scope)).toEqual([roundId]);
  });
});

describe("public room replaced by a data update", () => {
  const closed = snapshot("dota2:old:public", 3, 1_000_000 + 3 * 22_000 + 15_000);

  it("keeps the closed round's reveal when the new room has the same round number", () => {
    expect(keepsClosedRoundReveal(closed, snapshot("dota2:new:public", 3, closed.serverNow + 500), false)).toBe(true);
  });

  it("moves to the new room for the next round, before the answer closes, or in a party", () => {
    expect(keepsClosedRoundReveal(closed, snapshot("dota2:new:public", 4, closed.serverNow + 7_000), false)).toBe(
      false,
    );
    expect(
      keepsClosedRoundReveal(closed, snapshot("dota2:new:public", 3, closed.round.answerDeadline - 1), false),
    ).toBe(false);
    expect(keepsClosedRoundReveal(closed, snapshot("dota2:new:public", 3, closed.serverNow + 500), true)).toBe(false);
    expect(keepsClosedRoundReveal(closed, snapshot("dota2:old:public", 3, closed.serverNow + 500), false)).toBe(false);
    expect(keepsClosedRoundReveal(null, closed, false)).toBe(false);
  });
});
