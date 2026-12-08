import { describe, expect, it } from "vitest";
import { calibrationSignal, publicAnswersOpen, reportTotal } from "../src/lib/calibration-rules.mjs";

const noReports = { incorrect: 0, outdated: 0, ambiguous: 0, unclear: 0 };
const signal = (difficulty, total, correct, reports = noReports) =>
  calibrationSignal({ difficulty, total, correct, reports });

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

  it("omits raw English recommendation strings in favor of advice keys", () => {
    const signals = [
      signal(2, 19, 19),
      signal(2, 20, 20),
      signal(3, 20, 20),
      signal(2, 20, 4),
      signal(1, 20, 4),
      signal(2, 20, 12),
      signal(3, 0, 0, { ...noReports, ambiguous: 1 }),
      signal(3, 30, 18, { ...noReports, ambiguous: 2, incorrect: 1 }),
    ];
    for (const entry of signals) {
      expect(entry).not.toHaveProperty("recommendation");
      expect(entry.adviceKey).toMatch(/^calibration\.advice\./);
    }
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
