---------------------------- MODULE RoomSync ----------------------------
(***************************************************************************)
(* One browser tab syncing a public room around one phase deadline.       *)
(*                                                                         *)
(*   Gate      src/lib/room-sync.mjs  createRoomSyncGate, begin/observe   *)
(*   Wakes     src/components/arcade/use-room-polling.ts                  *)
(*   Request   src/components/arcade/use-arcade-room.ts  syncRoom         *)
(*                                                                         *)
(* Time is in ticks of TickMs. The network picks each request's latency   *)
(* from Latencies, or stalls it forever while Stalls remain. Focus,       *)
(* visibility, online and resume events force a sync at any tick when     *)
(* FocusWakes is TRUE.                                                    *)
(***************************************************************************)
EXTENDS Integers, RoomSyncCode

CONSTANTS
    TickMs,
    TimeoutTicks,        \* ROOM_SYNC_REQUEST_TIMEOUT_MS
    FloorTicks,          \* ROOM_SYNC_FORCE_REPLACE_AFTER_MS
    RetryTicks,          \* ROOM_SYNC_OVERDUE_RETRY_MS
    HeartbeatTicks,      \* ROOM_SYNC_HEARTBEAT_MS
    BackoffCap,          \* the exponent cap in roomSyncForceReplaceAfter
    ForcePolicy,         \* "code" (tables from room-sync.mjs), "floor" (#42), "always" (before #42)
    OverdueRetry,        \* the #70 loop that keeps forcing until fresh
    StaleResync,         \* #42: a stale snapshot after the deadline forces a sync
    FocusWakes,
    Latencies,
    Stalls,
    InitLastDurs,        \* 0 when no poll has succeeded yet
    Deadline,
    Bound,               \* the room must hold a fresh snapshot by Deadline + Bound
    Horizon

NONE == -1
STALL == -2

VARIABLES
    now,
    req,         \* the pending poll: [on, sent, due]; due = STALL never answers
    lastDur,     \* gate.observe: duration of the last successful poll
    forced,      \* gate forcedReplacements
    fresh,       \* a snapshot requested at or after Deadline has been applied
    overdueAt,   \* next deadline wake from useRoomPolling, NONE when idle
    hbAt,        \* next heartbeat
    stallsLeft

vars == <<now, req, lastDur, forced, fresh, overdueAt, hbAt, stallsLeft>>

Min(a, b) == IF a < b THEN a ELSE b

\* roomSyncForceReplaceAfter. scripts/check-formal-models.mjs writes the
\* RoomSyncCode tables from the real functions before each run.
ReplaceAfter ==
    CASE ForcePolicy = "always" -> 0
      [] ForcePolicy = "floor"  -> FloorTicks
      [] ForcePolicy = "code"   -> CodeReplaceAfter(Min(lastDur, TimeoutTicks), Min(forced, BackoffCap))

\* roomSyncAttemptAction
Action(force) ==
    IF ~req.on THEN "start"
    ELSE IF ForcePolicy = "code"
         THEN CodeAction(force, Min(now - req.sent, TimeoutTicks), ReplaceAfter)
    ELSE IF now - req.sent >= TimeoutTicks THEN "replace"
    ELSE IF force /\ now - req.sent >= ReplaceAfter THEN "replace"
    ELSE "reuse"

NewDues ==
    {now + l : l \in Latencies} \cup (IF stallsLeft > 0 THEN {STALL} ELSE {})

\* gate.begin followed by requestRoomSnapshot. A replaced poll is aborted and
\* never answers, which is what gate.isCurrent enforces.
Sync(force) ==
    LET a == Action(force) IN
    IF a = "reuse"
    THEN UNCHANGED <<req, forced, stallsLeft>>
    ELSE /\ \E d \in NewDues :
               /\ req' = [on |-> TRUE, sent |-> now, due |-> d]
               /\ stallsLeft' = IF d = STALL THEN stallsLeft - 1 ELSE stallsLeft
         \* The gate counts on without limit; Pow2 only reads up to BackoffCap.
         /\ forced' = IF a = "replace" /\ force /\ now - req.sent < TimeoutTicks
                      THEN Min(forced + 1, BackoffCap) ELSE forced

Answer ==
    /\ req.on /\ req.due = now
    /\ req' = [req EXCEPT !.on = FALSE]
    /\ lastDur' = now - req.sent
    /\ forced' = 0
    /\ fresh' = (fresh \/ req.sent >= Deadline)
    \* lastSnapshotRequestedAt changed, so the deadline effect reruns with delay 0.
    /\ overdueAt' = IF StaleResync /\ ~fresh' /\ now >= Deadline THEN now ELSE overdueAt
    /\ UNCHANGED <<now, hbAt, stallsLeft>>

DeadlineWake ==
    /\ overdueAt = now /\ ~fresh
    /\ Sync(TRUE)
    /\ overdueAt' = IF OverdueRetry THEN now + RetryTicks ELSE NONE
    /\ UNCHANGED <<now, lastDur, fresh, hbAt>>

Heartbeat ==
    /\ hbAt = now
    /\ Sync(FALSE)
    /\ hbAt' = now + HeartbeatTicks
    /\ UNCHANGED <<now, lastDur, fresh, overdueAt>>

FocusWake ==
    /\ FocusWakes
    /\ Sync(TRUE)
    /\ UNCHANGED <<now, lastDur, fresh, overdueAt, hbAt>>

Due == (req.on /\ req.due = now) \/ (overdueAt = now /\ ~fresh) \/ hbAt = now

Tick ==
    /\ now < Horizon /\ ~Due
    /\ now' = now + 1
    /\ UNCHANGED <<req, lastDur, forced, fresh, overdueAt, hbAt, stallsLeft>>

Done == now = Horizon /\ UNCHANGED vars

Init ==
    /\ now = 0
    /\ req = [on |-> FALSE, sent |-> 0, due |-> NONE]
    /\ lastDur \in InitLastDurs
    /\ forced = 0
    /\ fresh = FALSE
    /\ overdueAt = Deadline
    /\ hbAt \in 1..HeartbeatTicks
    /\ stallsLeft = Stalls

Next == Answer \/ DeadlineWake \/ Heartbeat \/ FocusWake \/ Tick \/ Done

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ now \in 0..Horizon
    /\ forced \in Nat
    /\ fresh \in BOOLEAN

(* The room shows the round that follows the deadline within Bound ticks.  *)
FreshByBound == now >= Deadline + Bound => fresh
=============================================================================
