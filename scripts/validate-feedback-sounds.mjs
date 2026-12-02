import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { answerFeedbackKind, DOTA_FEEDBACK_SOUNDS, dotaFeedbackSoundForKind } from "../src/lib/feedback-sounds.mjs";
import { SAMPLE_RATE, wavChannels } from "./lib/native-audio-output.mjs";

const failures = [];
const expectedKinds = ["lock", "correct", "wrong", "start"];
const expectedEvents = {
  lock: "ui_generic_button_click",
  correct: "General.Coins",
  wrong: "General.InvalidTarget_Invulnerable",
  start: "ui.matchmaking_find",
};
const expectedGains = {
  lock: [1],
  correct: [1],
  wrong: [1],
  start: [0.6, 1],
};
const seenSources = new Set();
let clipCount = 0;

if (JSON.stringify(Object.keys(DOTA_FEEDBACK_SOUNDS)) !== JSON.stringify(expectedKinds)) {
  failures.push("Every runtime UI cue must have one explicit Dota sound definition.");
}

for (const [kind, definition] of Object.entries(DOTA_FEEDBACK_SOUNDS)) {
  if (
    definition.event !== expectedEvents[kind] ||
    JSON.stringify(definition.clips.map((clip) => clip.gain)) !== JSON.stringify(expectedGains[kind])
  ) {
    failures.push(`${kind} no longer mirrors its reviewed Dota event and gain structure.`);
  }

  if (dotaFeedbackSoundForKind(kind) !== definition) {
    failures.push(`${kind} no longer resolves to its Dota UI cue.`);
  }

  for (const clip of definition.clips) {
    clipCount += 1;
    if (seenSources.has(clip.src)) failures.push(`${clip.src} is reused by multiple UI cue definitions.`);
    seenSources.add(clip.src);

    const soundPath = fileURLToPath(new URL(`../public${clip.src}`, import.meta.url));
    const sound = await readFile(soundPath);
    if (sound.subarray(0, 4).toString("ascii") !== "RIFF" || sound.subarray(8, 12).toString("ascii") !== "WAVE") {
      failures.push(`The ${kind} feedback asset ${clip.src} is not a valid RIFF/WAVE file.`);
    }

    const digest = createHash("sha256").update(sound).digest("hex");
    if (digest !== clip.sha256) {
      failures.push(`The ${kind} feedback asset hash changed: expected ${clip.sha256}, received ${digest}.`);
    }
  }
}

if (clipCount !== 5 || dotaFeedbackSoundForKind("not-a-cue") !== null) {
  failures.push("The reviewed four-event, five-clip Dota UI sound set changed unexpectedly.");
}

if (answerFeedbackKind(true) !== "correct" || answerFeedbackKind(false) !== "wrong") {
  failures.push("Answer results no longer map to the expected feedback kinds.");
}

const originalClick = await readFile(
  new URL("../public/assets/dota2/sounds/panorama_generic_button_click_01.wav", import.meta.url),
);
if (
  createHash("sha256").update(originalClick).digest("hex") !==
  "10abf2f53e7b3f9af78b843cac79eaef053c463663a5f099dcd5c538b2d62fe0"
) {
  failures.push("The original pick sound used as the native-output reference changed.");
}
const originalChannels = wavChannels(originalClick);
const paddedChannels = wavChannels(
  await readFile(new URL(`../public${DOTA_FEEDBACK_SOUNDS.lock.clips[0].src}`, import.meta.url)),
);
// Channels decode as floats in [-1, 1); compare in the 16-bit integer domain
// the runtime file was written in: round(original * bakedGain), clamped.
const { bakedGain, leadInSeconds, gain: lockGain } = DOTA_FEEDBACK_SOUNDS.lock.clips[0];
if (leadInSeconds !== 0.02) {
  failures.push(
    "The pick lead-in must stay 20 ms: native media output fades its first milliseconds and would cut the click attack.",
  );
}
if (bakedGain !== 1.6 || lockGain !== 1) {
  failures.push(
    "The pick WAV carries its loudness boost as bakedGain 1.6 and must play at gain 1, so the click matches the other cues and survives low volume.",
  );
}
const leadIn = Math.round(leadInSeconds * SAMPLE_RATE);
const toInt16 = (value) => Math.round(value * 32768);
const scaled = (value) => Math.max(-32768, Math.min(32767, Math.floor(toInt16(value) * bakedGain + 0.5)));
for (const [channel, original] of originalChannels.entries()) {
  const padded = paddedChannels[channel];
  if (
    !padded ||
    padded.length !== original.length + leadIn ||
    padded.slice(0, leadIn).some((value) => value !== 0) ||
    original.some((value, index) => scaled(value) !== toInt16(padded[index + leadIn]))
  ) {
    failures.push(
      "The runtime pick must carry every original sample at bakedGain after exactly leadInSeconds of silence.",
    );
  }
}

if (failures.length) {
  console.error(failures.map((failure) => `- ${failure}`).join("\n"));
  process.exit(1);
}

console.log(
  "Validated four Dota UI events, five runtime WAVs, and the 20 ms pick lead-in at the baked gain. Native output is checked by pnpm check:sounds.",
);
