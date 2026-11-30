import { roomSyncAttemptAction, roomSyncForceReplaceAfter } from "../../src/lib/room-sync.mjs";

const tuple = (items) => `<<${items.join(", ")}>>`;

export function moduleFor(values) {
  const tickMs = values.TickMs;
  const timeout = values.TimeoutTicks;
  const ticks = (ms) => Math.ceil(ms / tickMs);
  const range = (n) => Array.from({ length: n + 1 }, (_, i) => i);

  const replaceAfter = range(timeout).map((dur) =>
    tuple(
      range(values.BackoffCap).map((forced) =>
        ticks(roomSyncForceReplaceAfter(dur * tickMs, forced, values.FloorTicks * tickMs, timeout * tickMs)),
      ),
    ),
  );
  const action = [false, true].map((force) =>
    tuple(
      range(timeout).map((elapsed) =>
        tuple(
          range(timeout).map(
            (after) => `"${roomSyncAttemptAction(0, elapsed * tickMs, force, timeout * tickMs, after * tickMs)}"`,
          ),
        ),
      ),
    ),
  );

  return `---- MODULE RoomSyncCode ----
EXTENDS Integers
CodeReplaceAfterTable == ${tuple(replaceAfter)}
CodeActionTable == ${tuple(action)}
CodeReplaceAfter(dur, forced) == CodeReplaceAfterTable[dur + 1][forced + 1]
CodeAction(force, elapsed, after) == CodeActionTable[IF force THEN 2 ELSE 1][elapsed + 1][after + 1]
====
`;
}
