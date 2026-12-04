export declare function createFeedbackPlayer(options?: {
  AudioCtor?: typeof Audio;
  isHidden?: () => boolean;
  isOwner?: () => boolean;
}): {
  preload: () => number;
  play: (
    kind: "lock" | "correct" | "wrong" | "start",
    options?: { enabled?: boolean; volume?: number },
  ) => { requested: boolean; started: Promise<boolean>; reason?: string };
  pauseAll: () => void;
  setVolume: (volume: number) => void;
  resumeIfNeeded: () => { requested: boolean; started: Promise<boolean>; reason?: string };
  clearPending: () => void;
  pendingResult: () => string | null;
  created: () => number;
  has: (kind: string) => boolean;
};
