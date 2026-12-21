import { describe, expect, it } from "vitest";
import {
  buildSpellHint,
  containsAbilityLeak,
  containsAnswerLeak,
  containsFullNameLeak,
} from "../scripts/spell-hints.mjs";

describe("buildSpellHint", () => {
  it("redacts the hero and the ability name", () => {
    expect(buildSpellHint("Axe taunts enemies with Berserker's Call.", "Axe", "Berserker's Call")).toBe(
      "The caster taunts enemies with this ability.",
    );
  });

  it("redacts conjugated ability names instead of leaking clue two", () => {
    expect(buildSpellHint("Bane can attack Nightmared targets freely.", "Bane", "Nightmare")).toBe(
      "The caster can attack affected targets freely.",
    );
    expect(buildSpellHint("Reappears along with two additional doppelgangers.", "Phantom Lancer", "Doppelganger")).toBe(
      "Reappears along with two additional copies.",
    );
    expect(containsAbilityLeak("the distance glimpsed", "Glimpse")).toBe(true);
    expect(containsAbilityLeak("Once burrowed, it stuns.", "Burrow")).toBe(true);
    expect(containsAbilityLeak("the distance affected", "Glimpse")).toBe(false);
  });

  it("does not eat the words before the ability name", () => {
    expect(
      buildSpellHint("Taking damage while on the ground puts Tree Dance on cooldown.", "Monkey King", "Tree Dance"),
    ).toBe("Taking damage while on the ground puts this ability on cooldown.");
    expect(buildSpellHint("Pugna places a Nether Ward at the target location.", "Pugna", "Nether Ward")).toBe(
      "The caster places this ability at the target location.",
    );
  });

  it("keeps whole sentences inside a 60-word budget", () => {
    const sentence = "This sentence has exactly nine words in it, honestly.";
    const description = Array(7).fill(sentence).join(" ");
    expect(buildSpellHint(description, "Lich", "Ice Spire")).toBe(Array(6).fill(sentence).join(" "));
    const longSentence = description.replaceAll(". ", " ");
    expect(buildSpellHint(longSentence, "Lich", "Ice Spire")).toBe(longSentence);
  });

  it("falls back to the generic clue when the hero cannot be hidden", () => {
    expect(buildSpellHint("", "Axe", "Culling Blade")).toMatch(/No additional mechanical clue/);
  });
});

describe("leak detectors", () => {
  it("match hero words and full names", () => {
    expect(containsAnswerLeak("Skywrath Mage casts it", "Skywrath Mage")).toBe(true);
    expect(containsAnswerLeak("deals damage", "Skywrath Mage")).toBe(false);
    expect(containsFullNameLeak("Tree Dance puts him up a tree", "Tree Dance")).toBe(true);
    expect(containsFullNameLeak("dances in trees", "Tree Dance")).toBe(false);
  });
});
