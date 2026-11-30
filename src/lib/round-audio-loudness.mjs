import loudness from "../data/audio-loudness.json" with { type: "json" };

/**
 * @param {string | undefined} source
 */
export function roundClipGain(source) {
  const entry = source ? loudness.clips?.[source] : undefined;
  const gain = entry && typeof entry === "object" ? Number(entry.gain) : NaN;
  return Number.isFinite(gain) ? Math.min(1, Math.max(0.05, gain)) : 1;
}
