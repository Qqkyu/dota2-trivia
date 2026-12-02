export const PARTY_GONE_AFTER_MISSES = 2;

export function isStaleLobbyPayload(room: { waiting: boolean }, party: { playing: boolean; started: boolean }) {
  return room.waiting && (party.playing || party.started);
}

export function partyMissesAfter(misses: number, found: boolean) {
  return found ? 0 : misses + 1;
}

export function isPartyGone(misses: number) {
  return misses >= PARTY_GONE_AFTER_MISSES;
}
