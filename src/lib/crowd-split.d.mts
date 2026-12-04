export declare function crowdPercentage(count: number, total: number): number;

export declare function prioritizedKeyCounts(
  keyCounts: Array<{ answerKey: string; count: number }>,
  requiredKeys?: Array<string | null | undefined>,
  maxChoices?: number,
): Array<{ answerKey: string; count: number }>;

export declare function keyedCrowdSplitRows(
  keyCounts: Array<{ answerKey: string; count: number }>,
  total: number,
  options?: { correctKey?: string | null; selectedKey?: string | null; maxChoices?: number },
): {
  rows: Array<{ answerKey: string; count: number }>;
  otherCount: number;
};
