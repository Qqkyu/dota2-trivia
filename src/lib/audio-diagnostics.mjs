const MAX_EVENTS = 300;
const STORAGE_KEY = "queue-arcade:audio-debug";
const events = [];
const listeners = new Set();
let sequence = 0;

/**
 * @type {{ keepAlive: string, owner: (() => boolean) | null }}
 */
export const audioProbe = { keepAlive: "none", owner: null };

export function recordAudioEvent(kind, detail = {}) {
  const event = { seq: (sequence += 1), at: Date.now(), kind, ...detail };
  events.push(event);
  if (events.length > MAX_EVENTS) events.shift();
  for (const listener of listeners) listener(event);
  return event;
}

export function audioEvents() {
  return events.slice();
}

export function clearAudioEvents() {
  events.length = 0;
  for (const listener of listeners) listener(null);
}

export function subscribeAudioEvents(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function audioDiagnosticsEnabled() {
  if (typeof window === "undefined") return false;
  try {
    const flag = new URLSearchParams(window.location.search).get("audio-debug");
    if (flag === "1") window.localStorage.setItem(STORAGE_KEY, "1");
    if (flag === "0") window.localStorage.removeItem(STORAGE_KEY);
    return window.localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

const KEEP_ALIVE_KEY = "queue-arcade:keep-alive";
const KEEP_ALIVE_MODES = ["tone", "silence", "off"];
const modeListeners = new Set();

export function keepAliveMode() {
  if (typeof window === "undefined") return "tone";
  try {
    const stored = window.localStorage.getItem(KEEP_ALIVE_KEY);
    return KEEP_ALIVE_MODES.includes(stored) ? stored : "tone";
  } catch {
    return "tone";
  }
}

export function setKeepAliveMode(mode) {
  if (!KEEP_ALIVE_MODES.includes(mode)) return;
  try {
    window.localStorage.setItem(KEEP_ALIVE_KEY, mode);
  } catch {
    // Storage can be disabled; the hook falls back to the default.
  }
  recordAudioEvent("keepalive-mode", { mode });
  for (const listener of modeListeners) listener();
}

export function subscribeKeepAliveMode(listener) {
  modeListeners.add(listener);
  return () => modeListeners.delete(listener);
}

export function withAudioDebug(href) {
  if (!audioDiagnosticsEnabled() || typeof href !== "string") return href;
  return href.includes("audio-debug=") ? href : `${href}${href.includes("?") ? "&" : "?"}audio-debug=1`;
}
