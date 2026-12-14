---
name: verify-room-sync
description: "Model-check the public room sync (poll reuse, forced replacement, backoff, deadline retries) with TLA+. Use before you change src/lib/room-sync.mjs, src/components/arcade/use-room-polling.ts or syncRoom in use-arcade-room.ts, or when a room stalls, skips a round, or aborts polls on a slow link."
---

# Verify room sync

The promise: after a phase deadline, the room shows a snapshot requested after that deadline within a bound, on a fast link with one stalled poll and on a slow link with any number of focus events. When this breaks, players lose most of the next round (#70) or sit on the entry wait forever on 3G (#42).

## Does your change touch it?

Run the check when the diff touches any of these:

| Code | Model |
| --- | --- |
| [`src/lib/room-sync.mjs`](../../../src/lib/room-sync.mjs): `roomSyncForceReplaceAfter`, `roomSyncAttemptAction` | `ReplaceAfter`, `Action`. The runner builds their tables from the real functions. |
| [`src/lib/room-sync.mjs`](../../../src/lib/room-sync.mjs): `createRoomSyncGate` (`begin`, `observe`, `isCurrent`, `finish`) | `Sync`, `Answer`, the `forced` counter |
| [`src/lib/room-sync.mjs`](../../../src/lib/room-sync.mjs): the `ROOM_SYNC_*_MS` constants | `TimeoutTicks`, `FloorTicks`, `RetryTicks`, `HeartbeatTicks` in the two current configs |
| [`src/components/arcade/use-room-polling.ts`](../../../src/components/arcade/use-room-polling.ts): heartbeat, focus/visibility/online/resume wakes, the deadline effect and its overdue loop | `Heartbeat`, `FocusWake`, `DeadlineWake`, the `overdueAt` reset in `Answer` |
| [`src/components/arcade/use-arcade-room.ts`](../../../src/components/arcade/use-arcade-room.ts): `syncRoom` | `Sync` and `Answer` |

## Run it

```sh
pnpm check:models
```

It needs Java 11 or later. If `java -version` fails, run `mise install java@temurin-25`. The script downloads `tla2tools.jar` 1.7.4 to `~/.cache/tla2tools/` and checks its SHA-256. `node scripts/check-formal-models.mjs room-sync` runs only this model, in about 25 s.

Each line of output is one config in [`verification/room-sync/checks.json`](../../../verification/room-sync/checks.json):

- [`StalledDeadlinePoll.cfg`](../../../verification/room-sync/StalledDeadlinePoll.cfg) and [`SlowLink.cfg`](../../../verification/room-sync/SlowLink.cfg) model the current code and must hold.
- `Bug70-…`, `Bug42-…` and `NoBackoff-…` model past or broken code and must fail on `FreshByBound`. They prove that the model can still see those bugs.

The runner also fails when a `ROOM_SYNC_*_MS` constant no longer matches the current configs.

## Read a failure

Read every counterexample with the pstack `/statechart` skill. It prints the shortest path to the violation in plain steps. Then decide which case it is:

- **A real bug.** The trace is a sequence that the browser can produce: the network delays or stalls a request, a heartbeat or focus event fires, and the room has no fresh snapshot `Bound` ticks after `Deadline`. Fix the code. Do not raise `Bound` or remove a wake to make the check pass.
- **A modeling error.** The trace takes a step the code cannot take, for example an answer from a poll that the gate already aborted. Fix the model, then show that the three bug configs still fail.
- **An intended change.** You changed a constant or a wake on purpose. Update the current configs and the table above, rerun, and record why in the PR.

One tick is 250 ms. `Bound = 16` is 4 s. The slow-link bound is 80 ticks (20 s, two request timeouts). On 30 November 2026 the measured worst case was between 16 and 18 s.

## What it does not cover

- One tab and one room. The server, the round clock and party rooms are not in the model.
- A request with a latency in `Latencies` (250 to 500 ms on the fast link, 3 or 6 s on the slow link), or a stall. Other latencies are not checked.
- `requestRoomSnapshot` errors other than a stall, `identityGeneration` changes, and progressive clue wakes.
- The `createRoomSyncGate` abort and generation behavior that the model relies on is tested in [`tests/room-sync.test.mjs`](../../../tests/room-sync.test.mjs).

## Keep it in step

Last confirmed against the code at commit `23e67f2`. When `git log 23e67f2..HEAD -- src/lib/room-sync.mjs src/components/arcade/use-room-polling.ts src/components/arcade/use-arcade-room.ts` shows changes, read them against the table above. Move this commit forward only after you confirm that the model still describes the code.
