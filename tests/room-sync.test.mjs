import { describe, expect, it } from "vitest";
import {
  createRoomSyncGate,
  ROOM_SYNC_DEADLINE_GRACE_MS,
  ROOM_SYNC_FORCE_REPLACE_AFTER_MS,
  ROOM_SYNC_HEARTBEAT_MS,
  ROOM_SYNC_OVERDUE_RETRY_MS,
  ROOM_SYNC_REQUEST_TIMEOUT_MS,
  roomDeadlineSyncDelay,
  roomProgressiveClueSyncDeadline,
  roomSyncForceReplaceAfter,
} from "../src/lib/room-sync.mjs";

describe("createRoomSyncGate", () => {
  const startedAt = 10_000;

  it("reuses a healthy in-flight poll, replaces a hung one, and honors wakes and cancels", () => {
    const gate = createRoomSyncGate();
    const hung = gate.begin(startedAt);
    const hungPromise = new Promise(() => undefined);
    gate.attach(hung.generation, hungPromise);

    const reused = gate.begin(startedAt + ROOM_SYNC_REQUEST_TIMEOUT_MS - 1);
    expect(hung.action).toBe("start");
    expect(reused).toMatchObject({ action: "reuse", generation: hung.generation, promise: hungPromise });
    expect(hung.signal.aborted).toBe(false);

    const replacement = gate.begin(startedAt + ROOM_SYNC_REQUEST_TIMEOUT_MS);
    expect(replacement.action).toBe("replace");
    expect(replacement.generation).not.toBe(hung.generation);
    expect(hung.signal.aborted).toBe(true);
    expect(gate.isCurrent(replacement.generation)).toBe(true);

    gate.attach(replacement.generation, new Promise(() => undefined));
    // A forced wake reuses a young poll instead of aborting it.
    const youngWake = gate.begin(startedAt + ROOM_SYNC_REQUEST_TIMEOUT_MS + 1, true);
    expect(youngWake).toMatchObject({ action: "reuse", generation: replacement.generation });
    expect(replacement.signal.aborted).toBe(false);
    const wake = gate.begin(startedAt + ROOM_SYNC_REQUEST_TIMEOUT_MS + ROOM_SYNC_FORCE_REPLACE_AFTER_MS, true);
    gate.finish(replacement.generation);
    const afterStaleFinish = gate.begin(
      startedAt + ROOM_SYNC_REQUEST_TIMEOUT_MS + ROOM_SYNC_FORCE_REPLACE_AFTER_MS + 1,
    );
    expect(wake.action).toBe("replace");
    expect(replacement.signal.aborted).toBe(true);
    expect(gate.isCurrent(wake.generation)).toBe(true);
    expect(afterStaleFinish).toMatchObject({ action: "reuse", generation: wake.generation });

    gate.cancel();
    expect(wake.signal.aborted).toBe(true);
    expect(gate.begin(startedAt + ROOM_SYNC_REQUEST_TIMEOUT_MS + ROOM_SYNC_FORCE_REPLACE_AFTER_MS + 3).action).toBe(
      "start",
    );
  });
});

describe("deadline scheduling", () => {
  it("wakes just after an absolute deadline and never for a missing one", () => {
    expect(roomDeadlineSyncDelay(20_000, 19_000)).toBe(1_000 + ROOM_SYNC_DEADLINE_GRACE_MS);
    expect(roomDeadlineSyncDelay(20_000, 21_000)).toBe(0);
    expect(roomDeadlineSyncDelay(null, 21_000)).toBeNull();
  });

  it("refreshes exactly at the one-third clue boundaries", () => {
    expect(roomProgressiveClueSyncDeadline(25_000, 15_000, 1)).toBe(15_000);
    expect(roomProgressiveClueSyncDeadline(25_000, 15_000, 2)).toBe(20_000);
    expect(roomProgressiveClueSyncDeadline(25_000, 15_000, 3)).toBeNull();
    expect(roomProgressiveClueSyncDeadline(25_000, 0, 1)).toBeNull();
  });

  it("wakes Soundcheck at seven seconds left for the full cut", () => {
    expect(roomProgressiveClueSyncDeadline(25_000, 15_000, 1, "soundcheck")).toBe(15_000);
    expect(roomProgressiveClueSyncDeadline(25_000, 15_000, 2, "soundcheck")).toBe(18_000);
  });

  it("wakes Echo Hunt at seven seconds left for the full line", () => {
    expect(roomProgressiveClueSyncDeadline(25_000, 15_000, 2, "echo-hunt")).toBe(18_000);
  });

  it("keeps the reviewed five-second heartbeat", () => {
    expect(ROOM_SYNC_HEARTBEAT_MS).toBe(5_000);
  });
});

// Mirrors use-room-polling: one forced wake when the phase deadline passes,
// forced retries every ROOM_SYNC_OVERDUE_RETRY_MS after it, and the normal
// heartbeat. Returns when the first post-deadline poll completes.
function simulateDeadlineRecovery({ durations, observedDurationMs = null, until = 30_000 }) {
  const gate = createRoomSyncGate();
  if (observedDurationMs !== null) gate.observe(observedDurationMs);
  const inFlight = new Map();
  let started = 0;
  const wakes = [];
  for (let at = 0; at <= until; at += ROOM_SYNC_OVERDUE_RETRY_MS) wakes.push({ at, force: true });
  for (let at = 2_000; at <= until; at += ROOM_SYNC_HEARTBEAT_MS) wakes.push({ at, force: false });
  wakes.sort((a, b) => a.at - b.at);

  for (let now = 0; now <= until; now += 50) {
    for (const [generation, completesAt] of inFlight) {
      if (now < completesAt || !gate.isCurrent(generation)) continue;
      return { recoveredAt: completesAt, requests: started };
    }
    for (const wake of wakes.filter((entry) => entry.at === now)) {
      const attempt = gate.begin(now, wake.force);
      if (attempt.action === "reuse") continue;
      const duration = durations[Math.min(started, durations.length - 1)];
      started += 1;
      inFlight.set(attempt.generation, now + duration);
    }
  }
  return { recoveredAt: null, requests: started };
}

describe("recovery after a phase deadline (#70)", () => {
  it("replaces a stalled deadline poll within two seconds on a fast link", () => {
    const { recoveredAt } = simulateDeadlineRecovery({
      durations: [Number.POSITIVE_INFINITY, 200],
      observedDurationMs: 200,
    });
    expect(recoveredAt).not.toBeNull();
    expect(recoveredAt).toBeLessThanOrEqual(2_000);
  });

  it("lets a slow 3G poll finish instead of aborting it on every retry", () => {
    const { recoveredAt, requests } = simulateDeadlineRecovery({ durations: [4_000], observedDurationMs: 4_000 });
    expect(recoveredAt).toBe(4_000);
    expect(requests).toBe(1);
  });

  it("still replaces a stalled poll on a slow link, before the 10 s timeout", () => {
    const { recoveredAt } = simulateDeadlineRecovery({
      durations: [Number.POSITIVE_INFINITY, 4_000],
      observedDurationMs: 4_000,
    });
    expect(recoveredAt).not.toBeNull();
    expect(recoveredAt).toBeLessThan(ROOM_SYNC_REQUEST_TIMEOUT_MS + 4_000);
  });

  it("backs off when polls become slower than the last one, instead of aborting them forever", () => {
    const { recoveredAt, requests } = simulateDeadlineRecovery({ durations: [6_000], observedDurationMs: 2_000 });
    expect(recoveredAt).not.toBeNull();
    expect(recoveredAt).toBeLessThanOrEqual(20_000);
    expect(requests).toBeLessThanOrEqual(3);
  });

  it("waits twice the last poll time before a forced wake replaces a poll, within 1.5 s and the timeout", () => {
    expect(roomSyncForceReplaceAfter(null)).toBe(ROOM_SYNC_FORCE_REPLACE_AFTER_MS);
    expect(roomSyncForceReplaceAfter(200)).toBe(ROOM_SYNC_FORCE_REPLACE_AFTER_MS);
    expect(roomSyncForceReplaceAfter(4_000)).toBe(8_000);
    expect(roomSyncForceReplaceAfter(9_000)).toBe(ROOM_SYNC_REQUEST_TIMEOUT_MS);
    expect(roomSyncForceReplaceAfter(2_000, 1)).toBe(8_000);
    expect(roomSyncForceReplaceAfter(2_000, 2)).toBe(ROOM_SYNC_REQUEST_TIMEOUT_MS);
  });
});
