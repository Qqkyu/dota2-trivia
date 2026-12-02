import type { RoomSnapshot } from "@/lib/arcade-contract";
import { rememberGuestPendingVote } from "@/lib/guest-accuracy.mjs";

type PendingVoteStorage = Parameters<typeof rememberGuestPendingVote>[0];
type PendingVoteScope = { playerId: string; roomId: string };

export function fetchRoomSnapshot(query: URLSearchParams | string, signal?: AbortSignal) {
  return fetch(`/api/rounds?${query}`, { cache: "no-store", signal, priority: "high" } as RequestInit);
}

export function postVote(
  storage: PendingVoteStorage,
  scope: PendingVoteScope,
  body: { roundId: string } & Record<string, unknown>,
) {
  rememberGuestPendingVote(storage, body.roundId, scope);
  return fetch("/api/votes", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function keepsClosedRoundReveal(previous: RoomSnapshot | null, next: RoomSnapshot, inParty: boolean) {
  return Boolean(
    previous &&
      !inParty &&
      previous.room.id !== next.room.id &&
      previous.round.number === next.round.number &&
      next.serverNow >= previous.round.answerDeadline,
  );
}
