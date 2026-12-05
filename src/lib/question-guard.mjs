export function shouldBlockQuestionClipboard(phase) {
  return phase === "answering";
}

export function preventQuestionClipboard(event) {
  event?.preventDefault?.();
}
