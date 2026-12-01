export const MIN_INITIAL_ANSWER_TIME_MS = 8_000;
export const FRESH_ROUND_MIN_REMAINING_MS = 13_000;
export const MIN_WAIT_LESSON_MS = 3_000;

export function shouldShowEntryWaitLessons(remainingMs) {
  return Number.isFinite(remainingMs) && remainingMs >= MIN_WAIT_LESSON_MS;
}

/**
 * @param {{ phase?: unknown, answerDeadline?: unknown }} round
 * @param {number} serverNow
 * @param {number} [minimumAnswerTime]
 */
export function shouldWaitForNextRoundOnEntry(round, serverNow, minimumAnswerTime = FRESH_ROUND_MIN_REMAINING_MS) {
  if (
    !round ||
    round.phase !== "answering" ||
    typeof round.answerDeadline !== "number" ||
    !Number.isFinite(round.answerDeadline) ||
    !Number.isFinite(serverNow)
  ) {
    return true;
  }

  return round.answerDeadline - serverNow < minimumAnswerTime;
}
