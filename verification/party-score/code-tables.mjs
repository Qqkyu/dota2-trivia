import * as party from "../../src/lib/private-rooms.mjs";
import { crowdScoreMultiplier } from "../../src/lib/scoring.mjs";

const MAX_VOTERS = 4;
const HOST = "probe-host-0001";
const tuple = (items) => `<<${items.join(", ")}>>`;
const range = (n) => Array.from({ length: n + 1 }, (_, i) => i);
const tla = (value) => (value ? "TRUE" : "FALSE");

function room(steps) {
  party.resetPrivateRoomsForTests();
  party.createPrivateRoom({
    hostId: HOST,
    gameId: "dota2",
    contentVersion: "probe",
    games: ["trivia"],
    code: "PROBE",
    now: 1,
  });
  party.addPrivateRoomScore("PROBE", HOST, 1, 2, "round-1");
  steps();
  const score = party.getPrivateRoom("PROBE", 3, HOST).players.find((player) => player.self).score;
  const pending = party.pendingPrivateRoomRoundIds("PROBE", "round-2").includes("round-1");
  party.resetPrivateRoomsForTests();
  return { score, pending };
}

const bonus = (multiplier, awardVersion, total) =>
  party.applyPrivateRoomCrowdBonus("PROBE", "round-1", multiplier, 2, { awardVersion, total });

function applies(newerAward, laterTotal) {
  if (!laterTotal) return room(() => bonus(2, newerAward ? 0 : 1, 3)).score === 2;
  return (
    room(() => {
      bonus(1, 1, 3);
      bonus(2, newerAward ? 0 : 1, 2);
    }).score === 2
  );
}

export function moduleFor() {
  const mult = range(MAX_VOTERS).map((correct) =>
    tuple(range(MAX_VOTERS).map((total) => crowdScoreMultiplier(correct, total))),
  );
  const allowed = [false, true].map((newer) => tuple([false, true].map((later) => tla(applies(newer, later)))));
  const replaces =
    room(() => {
      bonus(1, 1, 3);
      bonus(2, 1, 4);
    }).score === 2;
  const pendingApplied = room(() => bonus(1, 1, 3)).pending;
  const pendingFresh = room(() => undefined).pending;
  return `---- MODULE PartyScoreCode ----
EXTENDS Integers
CodeMultTable == ${tuple(mult)}
CodeMult(correct, total) == CodeMultTable[correct + 1][total + 1]
CodeAllowedTable == ${tuple(allowed)}
CodeApplyAllowed(newerAward, laterTotal) == CodeAllowedTable[IF newerAward THEN 2 ELSE 1][IF laterTotal THEN 2 ELSE 1]
CodeReplaces == ${tla(replaces)}
CodePendingApplied == ${tla(pendingApplied)}
CodePendingFresh == ${tla(pendingFresh)}
====
`;
}
