import { ECHO_HUNT_FINAL_REVEAL_SECONDS, SOUNDCHECK_FINAL_REVEAL_SECONDS } from "./soundcheck.mjs";

export const ROOM_SYNC_REQUEST_TIMEOUT_MS = 10_000;
export const ROOM_SYNC_FORCE_REPLACE_AFTER_MS = 1_500;
export const ROOM_SYNC_DEADLINE_GRACE_MS = 75;
export const ROOM_SYNC_HEARTBEAT_MS = 5_000;
export const ROOM_SYNC_OVERDUE_RETRY_MS = ROOM_SYNC_FORCE_REPLACE_AFTER_MS;

export function roomSyncForceReplaceAfter(
  lastDurationMs,
  forcedReplacements = 0,
  floorMs = ROOM_SYNC_FORCE_REPLACE_AFTER_MS,
  timeoutMs = ROOM_SYNC_REQUEST_TIMEOUT_MS,
) {
  const base = Number.isFinite(lastDurationMs) && lastDurationMs > 0 ? Math.max(floorMs, lastDurationMs * 2) : floorMs;
  const backoff = 2 ** Math.min(Math.max(0, forcedReplacements), 8);
  return Math.min(timeoutMs, base * backoff);
}

export function roomSyncAttemptAction(
  pendingStartedAt,
  now,
  force = false,
  timeoutMs = ROOM_SYNC_REQUEST_TIMEOUT_MS,
  forceReplaceAfterMs = ROOM_SYNC_FORCE_REPLACE_AFTER_MS,
) {
  if (!Number.isFinite(pendingStartedAt)) return "start";

  const elapsed = now - pendingStartedAt;
  if (!Number.isFinite(now) || elapsed < 0 || elapsed >= timeoutMs) return "replace";
  if (force && elapsed >= forceReplaceAfterMs) return "replace";
  return "reuse";
}

export function roomDeadlineSyncDelay(deadline, now, graceMs = ROOM_SYNC_DEADLINE_GRACE_MS) {
  if (!Number.isFinite(deadline) || !Number.isFinite(now)) return null;
  return Math.max(0, deadline - now + graceMs);
}

export function roomProgressiveClueSyncDeadline(answerDeadline, answerDuration, clueStage, roundGame) {
  if (
    !Number.isFinite(answerDeadline) ||
    !Number.isFinite(answerDuration) ||
    answerDuration <= 0 ||
    (clueStage !== 1 && clueStage !== 2)
  ) {
    return null;
  }

  if (roundGame === "soundcheck" && clueStage === 2) {
    return answerDeadline - SOUNDCHECK_FINAL_REVEAL_SECONDS * 1_000;
  }
  if (roundGame === "echo-hunt" && clueStage === 2) {
    return answerDeadline - ECHO_HUNT_FINAL_REVEAL_SECONDS * 1_000;
  }

  return answerDeadline - (answerDuration * (3 - clueStage)) / 3;
}

export function createRoomSyncGate({ timeoutMs = ROOM_SYNC_REQUEST_TIMEOUT_MS } = {}) {
  let generation = 0;
  let pending = null;
  let lastDurationMs = null;
  let forcedReplacements = 0;

  return {
    begin(now = Date.now(), force = false) {
      const forceReplaceAfterMs = roomSyncForceReplaceAfter(
        lastDurationMs,
        forcedReplacements,
        ROOM_SYNC_FORCE_REPLACE_AFTER_MS,
        timeoutMs,
      );
      const action = roomSyncAttemptAction(pending?.startedAt ?? null, now, force, timeoutMs, forceReplaceAfterMs);
      if (action === "replace" && force && now - pending.startedAt < timeoutMs) forcedReplacements += 1;
      if (action === "reuse") {
        return {
          action,
          generation: pending.generation,
          promise: pending.promise,
          signal: pending.controller.signal,
        };
      }

      const replaced = pending;
      pending = null;
      replaced?.controller.abort();

      const controller = new AbortController();
      pending = {
        generation: ++generation,
        startedAt: now,
        controller,
        promise: null,
      };

      return {
        action,
        generation: pending.generation,
        promise: null,
        signal: controller.signal,
      };
    },

    attach(attemptGeneration, promise) {
      if (pending?.generation === attemptGeneration) pending.promise = promise;
      return promise;
    },

    observe(durationMs) {
      if (!Number.isFinite(durationMs) || durationMs < 0) return;
      lastDurationMs = durationMs;
      forcedReplacements = 0;
    },

    isCurrent(attemptGeneration) {
      return pending?.generation === attemptGeneration;
    },

    finish(attemptGeneration) {
      if (pending?.generation === attemptGeneration) pending = null;
    },

    cancel() {
      const cancelled = pending;
      pending = null;
      cancelled?.controller.abort();
    },
  };
}
