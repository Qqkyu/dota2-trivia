---------------------------- MODULE PartyScore ----------------------------
(***************************************************************************)
(* Party scores while votes and room polls interleave.                    *)
(*                                                                         *)
(*   Vote   src/app/api/votes/route.ts   recordRoundOutcome, then          *)
(*          addPrivateRoomScore (src/lib/private-rooms.mjs)                *)
(*   Poll   src/app/api/rounds/route.ts  privateRoomAwardVersion, await    *)
(*          getRoundCrowd, applyPrivateRoomCrowdBonus, then                *)
(*          pendingPrivateRoomRoundIds, privateRoomAwardVersion, await     *)
(*          getRoundCrowd for each, applyPrivateRoomCrowdBonus             *)
(*   Bonus  crowdScoreMultiplier (src/lib/scoring.mjs), as CodeMult        *)
(*                                                                         *)
(* Each step is one synchronous stretch of JavaScript between awaits.     *)
(* A correct vote is worth 1 base point, a wrong one 0.                   *)
(***************************************************************************)
EXTENDS Integers, FiniteSets, TLC, PartyScoreCode

CONSTANTS
    Members,
    Rounds,      \* 1..R; the clock runs answering 1, reveal 1, ..., reveal R, then later rounds
    Polls,       \* poll request slots; each slot runs one request
    Policy       \* "versioned" (now), "settle-once" (19a544c), "base-catchup" (810ae0f), "single-slot" (42ebb72)

NONE == -1
R == Cardinality(Rounds)
END == 2 * R
RoundAt(c) == IF c = END THEN R + 1 ELSE c \div 2 + 1
RevealAt(c) == c < END /\ c % 2 = 1

VARIABLES
    clock,
    vote,        \* vote[m][r]: "none", "sent", "stored" (crowd written), "done" (award added)
    right,       \* right[m][r]: the vote was correct
    crowd,       \* crowd[r]: [total, correct] in the vote store
    award,       \* award[m][r]: the pending award in the private room record
    score,
    version,     \* record.awardVersion
    settled,     \* record.settledRoundIds (old policies)
    poll,
    finalDone

vars == <<clock, vote, right, crowd, award, score, version, settled, poll, finalDone>>

NoAward == [has |-> FALSE, pts |-> 0, ver |-> 0, applied |-> NONE, total |-> NONE]
Mult(c) == CodeMult(c.correct, c.total)

Init ==
    /\ clock = 0
    /\ vote = [m \in Members |-> [r \in Rounds |-> "none"]]
    /\ right = [m \in Members |-> [r \in Rounds |-> FALSE]]
    /\ crowd = [r \in Rounds |-> [total |-> 0, correct |-> 0]]
    /\ award = [m \in Members |-> [r \in Rounds |-> NoAward]]
    /\ score = [m \in Members |-> 0]
    /\ version = 0
    /\ settled = {}
    /\ poll = [p \in Polls |-> [pc |-> "idle", round |-> 0, reveal |-> FALSE, v1 |-> 0,
                                cur |-> [total |-> 0, correct |-> 0], pend |-> {}, v2 |-> 0,
                                pendCrowd |-> [r \in Rounds |-> [total |-> 0, correct |-> 0]]]]
    /\ finalDone = FALSE

-----------------------------------------------------------------------------
(* applyPrivateRoomCrowdBonus for round r with multiplier k and a snapshot *)
(* [v, total] taken by the poll. Returns the new score and award maps.     *)
(* "versioned" reads its decisions from tables that                       *)
(* verification/party-score/code-tables.mjs builds by calling the real     *)
(* applyPrivateRoomCrowdBonus and pendingPrivateRoomRoundIds.              *)

ApplyVersioned(r, k, v, total, a, s) ==
    LET ok(m) == a[m][r].has /\ CodeApplyAllowed(a[m][r].ver > v, a[m][r].total > total)
        pts(m) == a[m][r].pts * k
        old(m) == IF a[m][r].applied = NONE \/ ~CodeReplaces THEN 0 ELSE a[m][r].applied
    IN  [score |-> [m \in Members |-> IF ok(m) THEN s[m] + pts(m) - old(m) ELSE s[m]],
         award |-> [m \in Members |-> IF ok(m)
                                     THEN [a[m] EXCEPT ![r].applied = pts(m), ![r].total = total]
                                     ELSE a[m]]]

ApplyOnce(r, k, a, s) ==
    LET ok(m) == r \notin settled /\ a[m][r].has /\ a[m][r].applied = NONE
    IN  [score |-> [m \in Members |-> IF ok(m) THEN s[m] + a[m][r].pts * k ELSE s[m]],
         award |-> [m \in Members |-> IF ok(m) THEN [a[m] EXCEPT ![r].applied = a[m][r].pts * k] ELSE a[m]]]

Apply(r, k, v, total, a, s) ==
    IF Policy = "versioned" THEN ApplyVersioned(r, k, v, total, a, s) ELSE ApplyOnce(r, k, a, s)

\* pendingPrivateRoomRoundIds
Unsettled(x) == IF x.applied = NONE THEN CodePendingFresh ELSE CodePendingApplied
Pending(cur, a, st) ==
    {r \in Rounds : r # cur /\ r \notin st /\ \E m \in Members : a[m][r].has /\
                     IF Policy = "versioned" THEN Unsettled(a[m][r]) ELSE a[m][r].applied = NONE}

-----------------------------------------------------------------------------
(* Votes: the route checks the phase when the request arrives, writes the  *)
(* crowd, and adds the award after that await.                             *)

Send(m, r) ==
    /\ clock = 2 * (r - 1) /\ vote[m][r] = "none"
    /\ \E ok \in BOOLEAN : right' = [right EXCEPT ![m][r] = ok]
    /\ vote' = [vote EXCEPT ![m][r] = "sent"]
    /\ UNCHANGED <<clock, crowd, award, score, version, settled, poll, finalDone>>

Store(m, r) ==
    /\ vote[m][r] = "sent"
    /\ vote' = [vote EXCEPT ![m][r] = "stored"]
    /\ crowd' = [crowd EXCEPT ![r] = [total |-> @.total + 1, correct |-> @.correct + (IF right[m][r] THEN 1 ELSE 0)]]
    /\ UNCHANGED <<clock, right, award, score, version, settled, poll, finalDone>>

AddAward(m, r) ==
    /\ vote[m][r] = "stored"
    /\ vote' = [vote EXCEPT ![m][r] = "done"]
    /\ version' = version + 1
    /\ LET fresh == [has |-> TRUE, pts |-> IF right[m][r] THEN 1 ELSE 0, ver |-> version + 1,
                     applied |-> NONE, total |-> NONE]
       IN  award' = [award EXCEPT ![m] =
                        [q \in Rounds |->
                           IF q = r THEN fresh
                           \* One pending slot per member: a new vote replaced the unsettled one.
                           ELSE IF Policy = "single-slot" /\ award[m][q].applied = NONE THEN NoAward
                           ELSE award[m][q]]]
    /\ UNCHANGED <<clock, right, crowd, score, settled, poll, finalDone>>

-----------------------------------------------------------------------------
(* Polls: GET /api/rounds for a private room.                              *)

Start(p) ==
    /\ poll[p].pc = "idle" /\ clock < END
    /\ poll' = [poll EXCEPT ![p].pc = "read", ![p].round = RoundAt(clock),
                            ![p].reveal = RevealAt(clock), ![p].v1 = version]
    /\ UNCHANGED <<clock, vote, right, crowd, award, score, version, settled, finalDone>>

Read(p) ==
    /\ poll[p].pc = "read"
    /\ poll' = [poll EXCEPT ![p].pc = "apply",
                            ![p].cur = IF poll[p].round \in Rounds THEN crowd[poll[p].round] ELSE @]
    /\ UNCHANGED <<clock, vote, right, crowd, award, score, version, settled, finalDone>>

ApplyCurrent(p) ==
    LET r == poll[p].round
        applied == IF poll[p].reveal
                   THEN Apply(r, Mult(poll[p].cur), poll[p].v1, poll[p].cur.total, award, score)
                   ELSE [score |-> score, award |-> award]
        st == IF poll[p].reveal /\ Policy # "versioned" THEN settled \cup {r} ELSE settled
        pend == IF Policy \in {"versioned", "settle-once"} THEN Pending(r, applied.award, st) ELSE {}
        \* flushStalePrivateRoomScores: base points, no crowd read.
        flush == IF Policy = "base-catchup" THEN Pending(r, applied.award, st) ELSE {}
        flushed == [m \in Members |-> applied.score[m] +
                       LET rs == {q \in flush : applied.award[m][q].has} IN
                       IF rs = {} THEN 0 ELSE LET q == CHOOSE x \in rs : TRUE IN applied.award[m][q].pts]
    IN
    /\ poll[p].pc = "apply"
    /\ score' = IF flush = {} THEN applied.score ELSE flushed
    /\ award' = IF flush = {} THEN applied.award
                ELSE [m \in Members |-> [q \in Rounds |->
                        IF q \in flush /\ applied.award[m][q].has
                        THEN [applied.award[m][q] EXCEPT !.applied = applied.award[m][q].pts]
                        ELSE applied.award[m][q]]]
    /\ settled' = st \cup flush
    /\ poll' = [poll EXCEPT ![p].pc = IF pend = {} THEN "done" ELSE "readPend",
                            ![p].pend = pend, ![p].v2 = version]
    /\ UNCHANGED <<clock, vote, right, crowd, version, finalDone>>

ReadPending(p) ==
    /\ poll[p].pc = "readPend"
    /\ poll' = [poll EXCEPT ![p].pc = "applyPend",
                            ![p].pendCrowd = [r \in Rounds |-> IF r \in poll[p].pend THEN crowd[r] ELSE @[r]]]
    /\ UNCHANGED <<clock, vote, right, crowd, award, score, version, settled, finalDone>>

RECURSIVE ApplyAll(_, _, _, _)
ApplyAll(rs, p, a, s) ==
    IF rs = {} THEN [score |-> s, award |-> a]
    ELSE LET r == CHOOSE x \in rs : TRUE
             c == poll[p].pendCrowd[r]
             next == Apply(r, Mult(c), poll[p].v2, c.total, a, s)
         IN  ApplyAll(rs \ {r}, p, next.award, next.score)

ApplyPending(p) ==
    LET result == ApplyAll(poll[p].pend, p, award, score) IN
    /\ poll[p].pc = "applyPend"
    /\ score' = result.score
    /\ award' = result.award
    /\ settled' = IF Policy = "settle-once" THEN settled \cup poll[p].pend ELSE settled
    /\ poll' = [poll EXCEPT ![p].pc = "done"]
    /\ UNCHANGED <<clock, vote, right, crowd, version, finalDone>>

Tick ==
    /\ clock < END
    /\ clock' = clock + 1
    /\ UNCHANGED <<vote, right, crowd, award, score, version, settled, poll, finalDone>>

-----------------------------------------------------------------------------
(* After every vote and poll finished, one more poll in a later round.     *)

Quiet ==
    /\ clock = END
    /\ \A m \in Members, r \in Rounds : vote[m][r] \in {"none", "done"}
    /\ \A p \in Polls : poll[p].pc \in {"idle", "done"}

RECURSIVE ApplyAll2(_)
ApplyAll2(rs) ==
    IF rs = {} THEN [score |-> score, award |-> award]
    ELSE LET r == CHOOSE x \in rs : TRUE
             rest == ApplyAll2(rs \ {r})
         IN  Apply(r, Mult(crowd[r]), version, crowd[r].total, rest.award, rest.score)

FinalPoll ==
    LET cur == R + 1
        pend == IF Policy \in {"versioned", "settle-once"} THEN Pending(cur, award, settled) ELSE {}
        flush == IF Policy = "base-catchup" THEN Pending(cur, award, settled) ELSE {}
        caught == ApplyAll2(pend)
    IN
    /\ Quiet /\ ~finalDone
    /\ score' = [m \in Members |-> caught.score[m] +
                   LET rs == {q \in flush : award[m][q].has} IN
                   IF rs = {} THEN 0 ELSE LET q == CHOOSE x \in rs : TRUE IN award[m][q].pts]
    /\ award' = caught.award
    /\ finalDone' = TRUE
    /\ UNCHANGED <<clock, vote, right, crowd, version, settled, poll>>

Done == finalDone /\ UNCHANGED vars

Next ==
    \/ \E m \in Members, r \in Rounds : Send(m, r) \/ Store(m, r) \/ AddAward(m, r)
    \/ \E p \in Polls : Start(p) \/ Read(p) \/ ApplyCurrent(p) \/ ReadPending(p) \/ ApplyPending(p)
    \/ Tick \/ FinalPoll \/ Done

Spec == Init /\ [][Next]_vars

MemberSymmetry == Permutations(Members)

-----------------------------------------------------------------------------
Expected(m) ==
    LET earned(r) == IF vote[m][r] = "done" /\ right[m][r] THEN Mult(crowd[r]) ELSE 0
        RECURSIVE Sum(_)
        Sum(rs) == IF rs = {} THEN 0 ELSE LET r == CHOOSE x \in rs : TRUE IN earned(r) + Sum(rs \ {r})
    IN  Sum(Rounds)

(* Once the party is quiet and one later poll ran, every member holds the  *)
(* base points of each accepted vote times its round's final crowd bonus.  *)
ScoresSettle == finalDone => \A m \in Members : score[m] = Expected(m)

(* No score ever exceeds what the member could still earn.                 *)
NeverOvercount == \A m \in Members : score[m] <= 2 * R
=============================================================================
