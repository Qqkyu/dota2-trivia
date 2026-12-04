import type { Translate } from "@/i18n/translator";

export declare function crowdSummaryLine(
  input: {
    total: number;
    rightCount: number;
    majorityLabel?: string | null;
    majorityIsRight?: boolean;
  },
  t: Translate,
  number: (value: number) => string,
): string;
