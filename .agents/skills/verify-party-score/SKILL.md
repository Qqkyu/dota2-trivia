---
name: verify-party-score
description: "Model-check party (private room) score settlement with TLA+: votes, reveal reads, late votes and missed reveals. Use before you change addPrivateRoomScore, applyPrivateRoomCrowdBonus, pendingPrivateRoomRoundIds or privateRoomAwardVersion in src/lib/private-rooms.mjs, the private-room parts of src/app/api/rounds/route.ts or src/app/api/votes/route.ts, or crowdScoreMultiplier; or when party scores come out wrong."
---

# Verify party scores

The promise: once a party is quiet and one later poll ran, each player holds the base points of every accepted vote times that round's final crowd bonus. When this breaks, players lose points they earned. That happened three times: 810ae0f, 19a544c and 8e8e411.

## Does your change touch it?

| Code | Model |
| --- | --- |
| [`src/app/api/votes/route.ts`](../../../src/app/api/votes/route.ts): `recordRoundOutcome`, then `addPrivateRoomScore` | `Send`, `Store`, `AddAward` |
| [`src/app/api/rounds/route.ts`](../../../src/app/api/rounds/route.ts): `privateRoomAwardVersion`, `getRoundCrowd`, `applyPrivateRoomCrowdBonus`, `pendingPrivateRoomRoundIds`, and the second version capture | `Start`, `Read`, `ApplyCurrent`, `ReadPending`, `ApplyPending` |
| [`src/lib/private-rooms.mjs`](../../../src/lib/private-rooms.mjs): `applyPrivateRoomCrowdBonus` and `pendingPrivateRoomRoundIds` | `ApplyVersioned`, `Pending`. The runner builds their decision tables by calling the real functions. |
| [`src/lib/scoring.mjs`](../../../src/lib/scoring.mjs): `crowdScoreMultiplier` | `CodeMult`, built from the real function |

Each model step is one synchronous stretch of JavaScript between two `await`s. If you add or move an `await` in either route, the steps change. Update the model before you trust a pass.

## Run it

```sh
pnpm check:models
```

Or run only this model with `node scripts/check-formal-models.mjs party-score`. It needs Java 11 or later; if `java -version` fails, run `mise install java@temurin-25`. This model takes about 30 s.

- [`LateVote.cfg`](../../../verification/party-score/LateVote.cfg) (three players, one round, two concurrent polls) and [`NextRound.cfg`](../../../verification/party-score/NextRound.cfg) (two players, two rounds, one poll) model the current code and must hold.
- `Bug810ae0f-…`, `Bug19a544c-…` and `Bug8e8e411-…` model the earlier settlement code and must fail on `ScoresSettle`. They prove that the model still sees those bugs.

## Read a failure

Read every counterexample with the pstack `/statechart` skill. Then decide:

- **A real bug.** The trace is an order of requests that the server can see. Example: a vote is stored, a reveal read settles the round, and then the vote's award arrives. Fix the code. Do not weaken `ScoresSettle`.
- **A modeling error.** The trace takes a step that the code cannot take, such as a poll that applies a bonus before its own read. Fix the model, then show that the three bug configs still fail.
- **An intended change.** For example, a new scoring rule. Update `Expected`, rerun, and say why in the PR.

## What it does not cover

- Up to three players and two rounds. A correct vote is worth 1 base point; speed points are not modeled.
- Members never join or leave. `leavePrivateRoom`, away players and the 128-award history cap are not modeled.
- One poll reads all pending crowds in one step, while the route reads them in parallel.
- Failed `getRoundCrowd` reads are not modeled. They leave a round pending, which the model already allows.
- Public rooms, guest recovery (`missedRoundResult`) and the scores shown before the vote grace ends.

## Keep it in step

Last confirmed against the code at commit `23e67f2`. When `git log 23e67f2..HEAD -- src/lib/private-rooms.mjs src/app/api/rounds/route.ts src/app/api/votes/route.ts src/lib/scoring.mjs` shows changes, read them against the table above. Move this commit forward only after you confirm that the model still describes the code.
