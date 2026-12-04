export const REPORT_REASONS = Object.freeze(["incorrect", "outdated", "ambiguous", "unclear"]);
export const CALIBRATION_MIN_SAMPLE = 20;
const CALIBRATION_REVIEW_REPORTS = 3;
export const QUESTION_REPORT_GRACE_MS = 20_000;

const EXPECTED_ACCURACY = {
  1: [0.65, 0.92],
  2: [0.45, 0.78],
  3: [0.25, 0.65],
};

export function reportTotal(reports) {
  return REPORT_REASONS.reduce((total, reason) => total + Math.max(0, reports?.[reason] ?? 0), 0);
}

export function publicAnswersOpen(clock, revealMs, marginMs = 2_000) {
  return clock.phase === "answering" || clock.msIntoPhase >= revealMs - marginMs;
}

export function calibrationSignal(input) {
  const total = Math.max(0, Math.floor(input.total));
  const correct = Math.max(0, Math.min(total, Math.floor(input.correct)));
  const reports = reportTotal(input.reports);
  const accuracy = total ? correct / total : null;
  const sampleReady = total >= CALIBRATION_MIN_SAMPLE;
  const [expectedMinimum, expectedMaximum] = EXPECTED_ACCURACY[input.difficulty] ?? EXPECTED_ACCURACY[2];

  if (reports > 0) {
    const reviewReady = reports >= CALIBRATION_REVIEW_REPORTS;
    return {
      status: "reported",
      label: reviewReady ? "Review reports" : "Watch reports",
      recommendation: reviewReady
        ? `${reports} independent reports—inspect the answer and wording.`
        : `Wait for ${CALIBRATION_REVIEW_REPORTS} independent reports before escalating.`,
      adviceKey: reviewReady ? "calibration.advice.reviewReports" : "calibration.advice.waitReports",
      adviceVars: { count: reviewReady ? reports : CALIBRATION_REVIEW_REPORTS },
      accuracy,
      sampleReady,
      expectedMinimum,
      expectedMaximum,
      reportTotal: reports,
      priority: 100 + Math.min(40, reports * 8) + (reviewReady ? 20 : 0),
    };
  }

  if (!sampleReady) {
    return {
      status: "collecting",
      label: "Collecting",
      recommendation: `${CALIBRATION_MIN_SAMPLE - total} more answers before calibration.`,
      adviceKey: "calibration.advice.collecting",
      adviceVars: { count: CALIBRATION_MIN_SAMPLE - total },
      accuracy,
      sampleReady,
      expectedMinimum,
      expectedMaximum,
      reportTotal: 0,
      priority: Math.min(19, total),
    };
  }

  if (accuracy > expectedMaximum) {
    return {
      status: "too-easy",
      label: "Too easy",
      recommendation:
        input.difficulty === 3 ? "Keep the tier; make the content or distractors harder." : "Consider a higher tier.",
      adviceKey: input.difficulty === 3 ? "calibration.advice.harderContent" : "calibration.advice.higherTier",
      accuracy,
      sampleReady,
      expectedMinimum,
      expectedMaximum,
      reportTotal: 0,
      priority: 70 + Math.round((accuracy - expectedMaximum) * 100),
    };
  }

  if (accuracy < expectedMinimum) {
    return {
      status: "too-hard",
      label: "Too hard",
      recommendation:
        input.difficulty === 1 ? "Review clarity or correctness before changing the tier." : "Consider a lower tier.",
      adviceKey: input.difficulty === 1 ? "calibration.advice.reviewClarity" : "calibration.advice.lowerTier",
      accuracy,
      sampleReady,
      expectedMinimum,
      expectedMaximum,
      reportTotal: 0,
      priority: 70 + Math.round((expectedMinimum - accuracy) * 100),
    };
  }

  return {
    status: "on-target",
    label: "On target",
    recommendation: "Observed accuracy fits this tier.",
    adviceKey: "calibration.advice.fits",
    accuracy,
    sampleReady,
    expectedMinimum,
    expectedMaximum,
    reportTotal: 0,
    priority: 30 + Math.min(20, Math.floor(total / 25)),
  };
}
