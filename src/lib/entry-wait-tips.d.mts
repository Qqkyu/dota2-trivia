import type { MessageKey } from "@/i18n/types";

export declare const ENTRY_WAIT_TIPS: ReadonlyArray<{ readonly id: string; readonly body: MessageKey }>;

export declare function shuffleEntryWaitTips(
  tips?: readonly { readonly id: string; readonly body: MessageKey }[],
  random?: () => number,
): Array<{ readonly id: string; readonly body: MessageKey }>;
