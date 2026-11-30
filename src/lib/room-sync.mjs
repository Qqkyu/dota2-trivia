import { ECHO_HUNT_FINAL_REVEAL_SECONDS, SOUNDCHECK_FINAL_REVEAL_SECONDS } from "./soundcheck.mjs";

// On a 3G link a snapshot can take several seconds while images load beside
// it; a 5 s timeout plus "force always replaces" aborted poll after poll and
// left the client stuck on the entry wait.
export const ROOM_SYNC_REQUEST_TIMEOUT_MS = 10_000;
export const ROOM_SYNC_FORCE_REPLACE_AFTER_MS = 1_500;
export const ROOM_SYNC_DEADLINE_GRACE_MS = 75;
export const ROOM_SYNC_HEARTBEAT_MS = 5_000;
// After a phase deadline passes, the page keeps forcing syncs at this gap until
// a fresh snapshot arrives. Without it, a stalled deadline poll was only
// replaced by the 10 s timeout, and the room lost most of the next round (#70).
export const ROOM_SYNC_OVERDUE_RETRY_MS = ROOM_SYNC_FORCE_REPLACE_AFTER_MS;

/**
 * A forced wake replaces a pending poll only after twice the last successful
 * poll time, so a slow 3G poll can finish while a stalled one on a fast link
 * is replaced after 1.5 s. Each forced replacement without a success between
 * them doubles the wait again, so a link that gets slower still completes a
 * poll. The 10 s timeout is the upper bound.
 */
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

/**
 * A forced wake (a deadline just passed) reuses a poll that is still young:
 * its answer is at most a round trip older than a fresh one would be, and the
 * deadline logic re-syncs if that answer turns out to predate the deadline.
 */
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

    /** Records how long a successful poll took. */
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
