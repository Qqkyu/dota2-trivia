export declare function requestWithRetry<T>(
  request: (signal: AbortSignal) => Promise<T>,
  options?: {
    signal?: AbortSignal;
    attempts?: number;
    timeoutMs?: number;
    retryDelayMs?: number;
    onRetry?: () => void;
  },
): Promise<T>;
