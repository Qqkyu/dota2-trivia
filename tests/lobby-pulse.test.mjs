import { afterEach, describe, expect, it, vi } from "vitest";
import {
  lobbyPulseFromPayload,
  lobbyServerNow,
  normalizeLobbyPulse,
  withPlayerId,
} from "../src/components/arcade/shared.ts";
import { PUBLIC_ARCADE_MODE } from "../src/lib/arcade-games.mjs";
import { GAME_CATALOGS } from "../src/lib/game-catalogs";
import { lobbyPulseSnapshot } from "../src/lib/lobby-pulse.ts";
import { liveRoundForSettings } from "../src/lib/private-room-rounds";
import { parsePublicRoomSettings } from "../src/lib/public-rooms";

const PULSE_ROUND_KEYS = ["answerDeadline", "answerDuration", "game", "nextGame", "number", "phase", "revealDeadline"];

afterEach(() => {
  vi.restoreAllMocks();
});

describe("lobby pulse", () => {
  it("carries the clock and the format, never a question, an answer or a round id", () => {
    const settings = parsePublicRoomSettings({ gameId: "dota2", mode: PUBLIC_ARCADE_MODE, filter: "Mixed" });
    const start = Date.UTC(2026, 0, 1);
    for (let time = start; time < start + 40 * 22_000; time += 11_000) {
      const pulse = lobbyPulseSnapshot(time);
      const live = liveRoundForSettings(settings, time);
      expect(live).not.toHaveProperty("error");
      const question = GAME_CATALOGS[live.room.gameId].questions.find((entry) => entry.id === live.round.questionId);
      const json = JSON.stringify(pulse);

      expect(Object.keys(pulse).sort()).toEqual(["activePlayers", "round", "serverNow"]);
      expect(Object.keys(pulse.round).sort()).toEqual(PULSE_ROUND_KEYS);
      expect(json).not.toContain(live.round.id);
      expect(json).not.toContain(live.round.questionId);
      expect(json).not.toContain(JSON.stringify(question.prompt));
      expect(json).not.toContain(JSON.stringify(question.answers[question.correctIndex]));
    }
  });

  it("drops anything but the clock and the format from a polled payload", () => {
    const pulse = normalizeLobbyPulse({
      serverNow: 1_000,
      activePlayers: 3,
      question: { prompt: "Which hero?" },
      round: {
        id: "dota2:v1:public:round:4",
        questionId: "hero-quote:axe",
        answers: ["Axe", "Bane", "Chen", "Doom"],
        correctIndex: 0,
        number: 4,
        game: "trivia",
        phase: "answering",
        answerDeadline: 2_000,
        revealDeadline: 3_000,
        answerDuration: 15_000,
        nextGame: "trivia",
      },
    });
    expect(Object.keys(pulse).sort()).toEqual(["round", "serverNow", "serverOffset"]);
    expect(Object.keys(pulse.round).sort()).toEqual(PULSE_ROUND_KEYS);
  });

  it("paints the server's own clock before the first tick, so server and client render the same digits", () => {
    vi.spyOn(Date, "now").mockReturnValue(50_000);
    const pulse = lobbyPulseFromPayload({ activePlayers: 0, serverNow: 80_000, round: null });
    vi.spyOn(Date, "now").mockReturnValue(53_000);
    expect(lobbyServerNow(pulse, null)).toBe(80_000);
    expect(lobbyServerNow(pulse, 51_000)).toBe(81_000);
  });
});

describe("player ID on media URLs", () => {
  it("adds the player ID to private media but never to shared art", () => {
    expect(withPlayerId("/api/art/heroes/axe.png", "guest-player-1")).toBe("/api/art/heroes/axe.png");
    expect(withPlayerId("/api/art/items/blink.png?v=2", "guest-player-1")).toBe("/api/art/items/blink.png?v=2");
    expect(withPlayerId("/api/round-audio?roundId=r1", "guest-player-1")).toBe(
      "/api/round-audio?roundId=r1&playerId=guest-player-1",
    );
  });
});
