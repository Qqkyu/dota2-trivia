export declare const audioProbe: { keepAlive: string; owner: (() => boolean) | null };

export declare function recordAudioEvent(
  kind: string,
  detail?: Record<string, unknown>,
): { seq: number; at: number; kind: string; [key: string]: unknown };

export declare function audioEvents(): Array<{ seq: number; at: number; kind: string; [key: string]: unknown }>;
export declare function clearAudioEvents(): void;
export declare function subscribeAudioEvents(listener: (event: unknown) => void): () => boolean;
export declare function audioDiagnosticsEnabled(): boolean;
export declare function keepAliveMode(): string;
export declare function setKeepAliveMode(mode: string): void;
export declare function subscribeKeepAliveMode(listener: () => void): () => boolean;
export declare function withAudioDebug(href: string): string;
