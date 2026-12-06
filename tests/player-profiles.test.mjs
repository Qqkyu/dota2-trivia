import { describe, expect, it } from "vitest";
import { pages as pageMessages } from "../src/i18n/messages/pages";
import { LIVE_ROUND_GAMES, PUBLIC_ROUND_FORMATS } from "../src/lib/arcade-games.mjs";
import { formatPreviewLeaksAnswer, formatPreviewsFromQuestions } from "../src/lib/format-preview.mjs";
import { answerStageForRound, summarizePlayerRounds } from "../src/lib/player-profile.mjs";
import { profileRecordsPreview } from "../src/lib/profile-records-state.mjs";
import {
  answerStageLabel,
  compactElapsedLabel,
  compareFormatMastery,
  groupFormatMastery,
  publicFormatsHaveIdentities,
} from "../src/lib/round-identity.mjs";
import {
  createSteamState,
  safeReturnTo,
  sessionTokenHash,
  steamIdFromClaimedId,
  steamLoginUrl,
  steamVerificationBody,
  verifySteamState,
} from "../src/lib/steam-auth.mjs";
import {
  FALLBACK_STEAM_DISPLAY_NAME,
  parseSteamCommunityProfile,
  safeAvatarUrl,
  steamIdentityNeedsEnrichment,
} from "../src/lib/steam-profile.mjs";

describe("player profiles and Steam OpenID boundaries", () => {
  it("summarizes rounds accurately without exposing catalog identifiers", () => {
    const rounds = [true, true, false, true, true, true, true, true, true, true, true].map((correct, index) => ({
      roundId: `round-${index}`,
      roundNumber: index,
      gameId: "dota2",
      questionId: `question-${index}`,
      questionRevision: `q1_${String(index).padStart(22, "0")}`,
      roundGame: index < 3 ? "spell-link" : "trivia",
      roundFormat: index < 3 ? "spell-link" : "classic-ability-values",
      correct,
      answerStage: index < 3 ? answerStageForRound("spell-link", 14_000 - index * 5_000, 15_000) : null,
      submittedAt: 1_000 + index,
    }));
    const summary = summarizePlayerRounds(rounds);
    const spell = summary.formats.find((format) => format.format === "spell-link");
    const serializedRecentRounds = JSON.stringify(summary.recentRounds);

    expect(summary.answered).toBe(11);
    expect(summary.correct).toBe(10);
    expect(summary.accuracy).toBe(91);
    expect(summary.currentStreak).toBe(8);
    expect(summary.bestStreak).toBe(8);
    expect(summary.bestTenCorrect).toBe(9);
    expect(summary.firstStageCorrect).toBe(1);
    expect(summary.progressiveAnswered).toBe(3);
    expect(summary.formats).toHaveLength(2);
    expect(spell).toMatchObject({
      firstStageCorrect: 1,
      secondStageCorrect: 1,
      thirdStageCorrect: 0,
      firstStageAnswered: 1,
      secondStageAnswered: 1,
      thirdStageAnswered: 1,
      progressiveAnswered: 3,
    });
    expect(summary.recentRounds).toHaveLength(10);
    expect(serializedRecentRounds).not.toContain("questionId");
    expect(serializedRecentRounds).not.toContain("questionRevision");
    expect(serializedRecentRounds).not.toContain("question-10");

    const crossReleaseSummary = summarizePlayerRounds([
      { ...rounds[0], roundId: "old-release", roundNumber: 99_999, correct: true, submittedAt: 1_000 },
      { ...rounds[1], roundId: "new-release", roundNumber: 1, correct: false, submittedAt: 2_000 },
    ]);
    expect(crossReleaseSummary.currentStreak).toBe(0);
    expect(crossReleaseSummary.recentRounds[0]?.roundId).toBe("new-release");
  });

  it("maps progressive answer stages to their live reveal schedules", () => {
    expect(answerStageForRound("soundcheck", 7_001, 15_000)).toBe(2);
    expect(answerStageForRound("soundcheck", 7_000, 15_000)).toBe(3);
    expect(answerStageForRound("echo-hunt", 7_001, 15_000)).toBe(2);
    expect(answerStageForRound("echo-hunt", 7_000, 15_000)).toBe(3);
    expect(answerStageForRound("aghanim-lab", 11_000, 15_000)).toBe(1);
    expect(answerStageForRound("aghanim-lab", 9_000, 15_000)).toBe(2);
    expect(answerStageForRound("aghanim-lab", 4_000, 15_000)).toBe(3);
    expect(answerStageForRound("quote-hunt", 11_000, 15_000)).toBe(1);
    expect(answerStageForRound("quote-hunt", 9_000, 15_000)).toBe(2);
    expect(answerStageForRound("quote-hunt", 4_000, 15_000)).toBe(3);
  });

  it("enforces Steam OpenID state, redirect, claimed-ID, and session hashing boundaries", () => {
    const secret = "validation-secret";
    const state = createSteamState({ secret, returnTo: "/profile?connected=1", now: 10_000, nonce: "a".repeat(24) });
    const verified = verifySteamState(state, { secret, now: 20_000 });
    const tampered = verifySteamState(`${state.slice(0, -1)}x`, { secret, now: 20_000 });
    const expired = verifySteamState(state, { secret, now: 10_000 + 10 * 60 * 1_000 + 1 });
    const login = steamLoginUrl("https://arcade.example", state);
    const verification = steamVerificationBody(
      new URLSearchParams({ "openid.mode": "id_res", "openid.claimed_id": "claimed", state: "ignored" }),
    );

    expect(verified?.returnTo).toBe("/profile?connected=1");
    expect(tampered).toBeNull();
    expect(expired).toBeNull();
    expect(safeReturnTo("https://evil.example")).toBe("/");
    expect(safeReturnTo("//evil.example")).toBe("/");
    expect(steamIdFromClaimedId("https://steamcommunity.com/openid/id/76561198000000000")).toBe("76561198000000000");
    expect(steamIdFromClaimedId("https://evil.example/openid/id/76561198000000000")).toBeNull();
    expect(login.origin).toBe("https://steamcommunity.com");
    expect(login.searchParams.get("openid.return_to")).toBe(
      `https://arcade.example/api/auth/steam/callback?state=${encodeURIComponent(state)}`,
    );
    expect(verification.get("openid.mode")).toBe("check_authentication");
    expect(verification.has("state")).toBe(false);
    expect(sessionTokenHash("session-token")).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("parses public Steam community profiles and allowlists avatar hosts", () => {
    const publicSteamId = "76561198000000000";
    const publicAvatar = "https://avatars.fastly.steamstatic.com/queuearcade_full.jpg";
    const communityProfile = parseSteamCommunityProfile(
      `<?xml version="1.0" encoding="UTF-8"?><profile><steamID64>${publicSteamId}</steamID64><steamID><![CDATA[ Queue  Player ]]></steamID><avatarFull><![CDATA[${publicAvatar}]]></avatarFull></profile>`,
      publicSteamId,
    );
    const mismatchedProfile = parseSteamCommunityProfile(
      `<?xml version="1.0" encoding="UTF-8"?><profile><steamID64>76561198000000001</steamID64><steamID>Other</steamID><avatarFull>${publicAvatar}</avatarFull></profile>`,
      publicSteamId,
    );

    expect(communityProfile).toEqual({ displayName: "Queue Player", avatarUrl: publicAvatar });
    expect(mismatchedProfile).toBeNull();
    expect(safeAvatarUrl("http://avatars.steamstatic.com/queuearcade_full.jpg")).toBeNull();
    expect(safeAvatarUrl("https://evil.example/queuearcade_full.jpg")).toBeNull();
    expect(safeAvatarUrl(publicAvatar)).toBe(publicAvatar);
    expect(steamIdentityNeedsEnrichment({ displayName: FALLBACK_STEAM_DISPLAY_NAME, avatarUrl: null })).toBe(true);
    expect(steamIdentityNeedsEnrichment({ displayName: "Queue Player", avatarUrl: publicAvatar })).toBe(false);
  });

  it("groups and compares format mastery against room averages", () => {
    const mastery = groupFormatMastery([
      { format: "classic-ability-values", answered: 4, correct: 2, accuracy: 50 },
      { format: "classic-item-prices", answered: 2, correct: 2, accuracy: 100 },
      { format: "spell-link", answered: 3, correct: 3, accuracy: 100 },
    ]);
    const classic = mastery.find((row) => row.game === "trivia");
    const fogged = mastery.find((row) => row.game === "fogged-vision");

    expect(publicFormatsHaveIdentities()).toBe(true);
    expect(mastery).toHaveLength(LIVE_ROUND_GAMES.length);
    expect(PUBLIC_ROUND_FORMATS).toHaveLength(13);
    expect(classic).toMatchObject({
      label: "Classic Trivia",
      look: "Four choices",
      answered: 6,
      accuracy: 67,
    });
    expect(classic.slices.map((slice) => slice.label)).toEqual(["Mana, cooldown, damage", "Item gold"]);
    expect(fogged?.accuracy).toBeNull();
    expect(answerStageLabel(1)).toBe("early");
    expect(answerStageLabel(2)).toBe("mid");
    expect(answerStageLabel(3)).toBe("late");
    expect(compactElapsedLabel(1_000, 1_000 + 45_000)).toBe("45s");
    expect(compactElapsedLabel(1_000, 1_000 + 3 * 60_000)).toBe("3m");

    const compared = compareFormatMastery(
      [
        {
          format: "classic-ability-values",
          answered: 4,
          correct: 2,
          accuracy: 50,
          firstStageCorrect: 0,
          progressiveAnswered: 0,
        },
        {
          format: "classic-item-prices",
          answered: 2,
          correct: 2,
          accuracy: 100,
          firstStageCorrect: 0,
          progressiveAnswered: 0,
        },
        {
          format: "spell-link",
          answered: 5,
          correct: 4,
          accuracy: 80,
          firstStageCorrect: 2,
          secondStageCorrect: 1,
          thirdStageCorrect: 1,
          firstStageAnswered: 3,
          secondStageAnswered: 1,
          thirdStageAnswered: 1,
          progressiveAnswered: 5,
        },
      ],
      [
        { game: "trivia", total: 20, correct: 8 },
        { game: "spell-link", total: 10, correct: 9 },
      ],
    );
    const comparedClassic = compared.find((row) => row.game === "trivia");
    const comparedSpell = compared.find((row) => row.game === "spell-link");
    const comparedFogged = compared.find((row) => row.game === "fogged-vision");
    const shortPreview = profileRecordsPreview("short");
    const longPreview = profileRecordsPreview("long");

    expect(compared).toHaveLength(LIVE_ROUND_GAMES.length);
    expect(comparedClassic).toMatchObject({ you: 67, room: 40 });
    expect(comparedSpell).toMatchObject({ you: 80, room: 90, early: { correct: 2, answered: 3 } });
    expect(comparedSpell.clues.map((clue) => `${clue.stage}:${clue.correct}/${clue.answered}`).join(",")).toBe(
      "1:2/3,2:1/1,3:1/1",
    );
    expect(comparedFogged).toMatchObject({ you: null, room: null, early: null, clues: [] });
    expect(shortPreview.formats.every((row) => row.room === null)).toBe(true);
    expect(longPreview.formats.find((row) => row.game === "trivia")?.room).toBe(45);
    expect(longPreview.formats).toHaveLength(10);
  });

  it("builds answer-safe format mastery previews and resolves sample copy", () => {
    const previews = formatPreviewsFromQuestions([
      {
        id: "ability-owner:secret",
        kind: "mana-cost",
        prompt: "How much mana does Shadow Poison cost?",
        answers: ["50", "70", "80", "100"],
        correctIndex: 2,
        explanation: "It costs 80.",
        image: { src: "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/poison.png", alt: "Shadow Poison" },
      },
      {
        kind: "fogged-hero",
        prompt: "Who is this hero?",
        image: {
          src: "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/pudge.png",
          alt: "Pudge",
        },
      },
      {
        kind: "aghanim-upgrade",
        prompt: "Whose upgrade is this?",
        aghanim: {
          effect: "After using a mobility spell, the next attack burns extra maximum mana.",
          upgradeType: "scepter",
          abilityName: "Blink",
        },
      },
    ]);
    const longPreview = profileRecordsPreview("long");

    expect(previews.trivia?.prompt).toBeTruthy();
    expect(previews.trivia?.answers).toContain("80");
    expect(formatPreviewLeaksAnswer(previews.trivia)).toBe(false);
    expect(formatPreviewLeaksAnswer(previews["fogged-vision"])).toBe(false);
    expect(formatPreviewLeaksAnswer(previews["aghanim-lab"])).toBe(false);
    expect(previews["fogged-vision"]?.image?.alt).toBe("");
    expect(previews["fogged-vision"]?.fogged).toBe(true);
    expect(previews["aghanim-lab"]?.image?.src).toContain("ultimate_scepter");
    expect(JSON.stringify(previews["aghanim-lab"])).not.toContain("Blink");
    expect(longPreview.formats.find((row) => row.game === "trivia")?.preview?.prompt).toBe(
      "profile.sample.trivia.prompt",
    );
    expect(pageMessages["profile.sample.trivia.prompt"]).toBe("How much does Pipe of Insight cost?");
    expect(longPreview.formats.find((row) => row.game === "quote-hunt")?.preview?.detail).toBe(
      "profile.sample.quote.detail",
    );
    expect(pageMessages["profile.sample.quote.detail"]).toBe(
      "The only thing that could ever make me turn on my allies...",
    );
  });
});
