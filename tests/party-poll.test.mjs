import { describe, expect, it } from "vitest";
import { isPartyGone, isStaleLobbyPayload, partyMissesAfter } from "../src/components/party-poll.ts";

function goneAfter(results) {
  let misses = 0;
  for (const found of results) {
    misses = partyMissesAfter(misses, found);
    if (isPartyGone(misses)) return true;
  }
  return false;
}

describe("party poll", () => {
  it("does not send a running party back to its lobby on a response captured before the start", () => {
    const lobby = { waiting: true };
    expect(isStaleLobbyPayload(lobby, { playing: true, started: false })).toBe(true);
    expect(isStaleLobbyPayload(lobby, { playing: false, started: true })).toBe(true);
    expect(isStaleLobbyPayload(lobby, { playing: false, started: false })).toBe(false);
    expect(isStaleLobbyPayload({ waiting: false }, { playing: true, started: true })).toBe(false);
  });

  it("counts a party as gone only after two misses in a row", () => {
    expect(goneAfter([false])).toBe(false);
    expect(goneAfter([false, true, false, true, false])).toBe(false);
    expect(goneAfter([true, false, false])).toBe(true);
  });
});
