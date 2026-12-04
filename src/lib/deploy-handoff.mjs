import { createHash, randomUUID } from "node:crypto";

export const HANDOFF_PARTY_WAIT_MS = 10 * 60_000;
export const HANDOFF_MAX_WAIT_MS = 12 * 60_000;
const HANDOFF_REVEAL_WINDOW_MS = Object.freeze([1_000, 4_000]);
const LIVE_INFO_TTL_MS = 3_000;
const LIVE_INFO_TIMEOUT_MS = 2_500;

const selfInstance = createHash("sha256")
  .update(process.env.RENDER_INSTANCE_ID || randomUUID())
  .digest("hex")
  .slice(0, 12);

export function instanceId() {
  return selfInstance;
}

export function releaseId(env = process.env) {
  return env.RENDER_GIT_COMMIT?.slice(0, 12) || "local";
}

function handoffEnabled(env = process.env) {
  return env.ARCADE_DEPLOY_HANDOFF === "on";
}

export function handoffDecision({ now, waitingSince, live, selfInstance: self, clock }) {
  if (!live) return { ready: true, reason: "no-live-server" };
  if (live.instance && live.instance === self) return { ready: true, reason: "already-live" };
  const waited = now - waitingSince;
  if (waited >= HANDOFF_MAX_WAIT_MS) return { ready: true, reason: "max-wait" };
  if (typeof live.openParties === "number" && live.openParties > 0 && waited < HANDOFF_PARTY_WAIT_MS) {
    return { ready: false, reason: "parties" };
  }
  const [from, to] = HANDOFF_REVEAL_WINDOW_MS;
  const inWindow = clock.phase === "reveal" && clock.msIntoPhase >= from && clock.msIntoPhase <= to;
  return inWindow ? { ready: true, reason: "reveal-window" } : { ready: false, reason: "round" };
}

const state = (globalThis.__queueArcadeHandoff ??= {
  readyAt: null,
  waitingSince: null,
  live: undefined,
  liveCheckedAt: 0,
  lastReason: null,
});

async function fetchLiveServer(origin) {
  try {
    const response = await fetch(new URL("/api/health", origin), {
      cache: "no-store",
      headers: { "x-queue-arcade-handoff": selfInstance },
      signal: AbortSignal.timeout(LIVE_INFO_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const body = await response.json();
    if (body?.status !== "ready") return null;
    return {
      instance: typeof body.instance === "string" ? body.instance : undefined,
      openParties: typeof body.parties?.open === "number" ? body.parties.open : undefined,
    };
  } catch {
    return null;
  }
}

export async function handoffReadiness({
  origin,
  clock,
  now = Date.now(),
  env = process.env,
  fetchLive = fetchLiveServer,
  log = (line) => console.log(line),
}) {
  if (!handoffEnabled(env) || state.readyAt !== null) return { ready: true, reason: "live" };
  state.waitingSince ??= now;
  if (state.live === undefined || now - state.liveCheckedAt >= LIVE_INFO_TTL_MS) {
    state.live = await fetchLive(origin);
    state.liveCheckedAt = now;
  }
  const decision = handoffDecision({
    now,
    waitingSince: state.waitingSince,
    live: state.live,
    selfInstance,
    clock,
  });
  if (decision.ready || decision.reason !== state.lastReason) {
    log(
      `[queue-arcade:handoff] ${JSON.stringify({
        at: new Date(now).toISOString(),
        instance: selfInstance,
        ready: decision.ready,
        reason: decision.reason,
        waitedMs: now - state.waitingSince,
        liveInstance: state.live?.instance ?? null,
        openParties: state.live?.openParties ?? null,
        round: clock.number,
        phase: clock.phase,
        msIntoPhase: clock.msIntoPhase,
      })}`,
    );
    state.lastReason = decision.reason;
  }
  if (decision.ready) state.readyAt = now;
  return decision;
}

export function resetHandoffForTests() {
  state.readyAt = null;
  state.waitingSince = null;
  state.live = undefined;
  state.liveCheckedAt = 0;
  state.lastReason = null;
}
