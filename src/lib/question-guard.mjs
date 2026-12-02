export function shouldBlockQuestionClipboard(phase) {
  return phase === "answering";
}

/** @param {{ preventDefault?: () => void } | null | undefined} event */
export function preventQuestionClipboard(event) {
  event?.preventDefault?.();
}
