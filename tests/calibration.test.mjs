import { describe, expect, it } from "vitest";
import {
  CALIBRATION_MIN_SAMPLE,
  CALIBRATION_REVIEW_REPORTS,
  QUESTION_REPORT_GRACE_MS,
  REPORT_REASONS,
  calibrationSignal,
  publicAnswersOpen,
  reportTotal,
} from "../src/lib/calibration.mjs";

const noReports = { incorrect: 0, outdated: 0, ambiguous: 0, unclear: 0 };
const signal = (difficulty, total, correct, reports = noReports) =>
  calibrationSignal({ difficulty, total, correct, reports });

describe("calibration thresholds", () => {
  it("keeps the reviewed constants", () => {
    expect(CALIBRATION_MIN_SAMPLE).toBe(20);
    expect(CALIBRATION_REVIEW_REPORTS).toBe(3);
    expect(QUESTION_REPORT_GRACE_MS).toBe(20_000);
    expect([...REPORT_REASONS]).toEqual(["incorrect", "outdated", "ambiguous", "unclear"]);
  });
});

describe("calibrationSignal", () => {
  it("collects until the minimum sample", () => {
    expect(signal(2, 19, 19)).toMatchObject({ status: "collecting", sampleReady: false });
  });

  it("classifies sampled accuracy against the tier band", () => {
    expect(signal(2, 20, 20).status).toBe("too-easy");
    expect(signal(2, 20, 4).status).toBe("too-hard");
    expect(signal(2, 20, 12).status).toBe("on-target");
  });

  it("escalates reports after three independent players", () => {
    const watched = signal(3, 0, 0, { ...noReports, ambiguous: 1 });
    const reviewed = signal(3, 30, 18, { ...noReports, ambiguous: 2, incorrect: 1 });
    expect(watched).toMatchObject({ status: "reported", label: "Watch reports" });
    expect(reviewed).toMatchObject({ status: "reported", label: "Review reports", reportTotal: 3 });
    expect(reportTotal({ ...noReports, unclear: 3 })).toBe(3);
  });
});

describe("publicAnswersOpen", () => {
  it("allows a new public snapshot only in the early part of a reveal", () => {
    expect(publicAnswersOpen({ phase: "answering", msIntoPhase: 0 }, 7_000)).toBe(true);
    expect(publicAnswersOpen({ phase: "answering", msIntoPhase: 14_999 }, 7_000)).toBe(true);
    expect(publicAnswersOpen({ phase: "reveal", msIntoPhase: 0 }, 7_000)).toBe(false);
    expect(publicAnswersOpen({ phase: "reveal", msIntoPhase: 4_999 }, 7_000)).toBe(false);
    expect(publicAnswersOpen({ phase: "reveal", msIntoPhase: 5_000 }, 7_000)).toBe(true);
  });
});
