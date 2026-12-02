import { afterEach, describe, expect, it, vi } from "vitest";
import { DAILY_SLOTS } from "../src/lib/daily.mjs";

const previousSecret = process.env.ARCADE_AUTH_SECRET;

afterEach(() => {
  if (previousSecret === undefined) delete process.env.ARCADE_AUTH_SECRET;
  else process.env.ARCADE_AUTH_SECRET = previousSecret;
  vi.resetModules();
});

async function upcomingWithSecret(secret) {
  vi.resetModules();
  process.env.ARCADE_AUTH_SECRET = secret;
  const { dailyQuestion, dailyRoundPayload } = await import("../src/lib/daily-deck");
  const { publicRoomFor, questionForPublicRound } = await import("../src/lib/public-rooms");
  const labels = { hiddenHero: "Hidden hero", spellLink: "Spell Link" };
  const daily = Array.from({ length: 10 }, (_, index) =>
    DAILY_SLOTS.map((game, slot) =>
      game === "estimate"
        ? dailyRoundPayload(index + 1, slot, 1, "en", labels, true, 0).estimate.subject.name
        : dailyQuestion(index + 1, slot).id,
    ),
  ).flat();
  const room = publicRoomFor({ gameId: "dota2" });
  const publicRounds = Array.from({ length: 24 }, (_, round) => questionForPublicRound(room, round).id);
  const { privateRoundAt } = await import("../src/lib/private-room-rounds");
  const record = {
    code: "ABCDEF",
    roomId: "dota2:private:ABCDEF",
    gameId: "dota2",
    contentVersion: room.contentVersion,
    startedAt: 0,
  };
  const privateRounds = Array.from({ length: 24 }, (_, round) => privateRoundAt(record, round, 0).questionId);
  return { daily, publicRounds, privateRounds };
}

describe("deck order secret", () => {
  it("orders the daily, public and private decks by the server secret, not only by public inputs", async () => {
    const first = await upcomingWithSecret("a".repeat(64));
    const other = await upcomingWithSecret("b".repeat(64));
    expect(other.daily).not.toEqual(first.daily);
    expect(other.publicRounds).not.toEqual(first.publicRounds);
    expect(other.privateRounds).not.toEqual(first.privateRounds);
  }, 60_000);
});
