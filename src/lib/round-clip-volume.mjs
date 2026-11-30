/**
 * @param {number} gameVolume
 * @param {unknown} gain
 */
export function roundClipVolume(gameVolume, gain) {
  const factor = Number(gain);
  return Math.min(1, Math.max(0, gameVolume * (Number.isFinite(factor) && factor > 0 ? factor : 1)));
}

/** @param {number} gameVolume @param {{ dataset?: DOMStringMap }} audio */
export function elementClipVolume(gameVolume, audio) {
  return roundClipVolume(gameVolume, audio.dataset?.gain);
}
