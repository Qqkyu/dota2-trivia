import { describe, expect, it } from "vitest";
import {
  DAILY_MAX_POINTS,
  DAILY_SLOTS,
  currentDailyStreak,
  dailyFinishMetrics,
  dailyNumberForDate,
  dailyRoundId,
  dailyRoundMetrics,
  dailyShareText,
  estimatePoints,
  flashbackYearPoints,
  isDailyPoints,
  isOpenDailyNumber,
  nextDailyStreak,
  openDailyNumbers,
  parseDailyRoundId,
  stagedRoundPoints,
  summarizeDailyCounts,
} from "../src/lib/daily.mjs";

describe("daily numbers", () => {
  it("counts local calendar days from 27 November 2026", () => {
    expect(dailyNumberForDate(new Date(2026, 10, 27, 0, 1))).toBe(1);
    expect(dailyNumberForDate(new Date(2026, 10, 27, 23, 59))).toBe(1);
    expect(dailyNumberForDate(new Date(2026, 10, 28, 0, 0))).toBe(2);
    expect(dailyNumberForDate(new Date(2027, 0, 1, 12))).toBe(36);
  });

  it("opens only the dates in use somewhere on Earth", () => {
    const noon = Date.UTC(2026, 11, 1, 12);
    expect(openDailyNumbers(noon)).toEqual({ earliest: 5, latest: 6 });
    expect(isOpenDailyNumber(4, noon)).toBe(false);
    expect(isOpenDailyNumber(5, noon)).toBe(true);
    expect(isOpenDailyNumber(6, noon)).toBe(true);
    expect(isOpenDailyNumber(7, noon)).toBe(false);
    expect(isOpenDailyNumber(5.5, noon)).toBe(false);
  });

  it("opens a day when UTC+14 reaches it and closes it when UTC-12 leaves it", () => {
    const tomorrowInKiribati = Date.UTC(2026, 11, 1, 10);
    expect(openDailyNumbers(tomorrowInKiribati - 1).latest).toBe(5);
    expect(openDailyNumbers(tomorrowInKiribati).latest).toBe(6);
    const todayInBakerIsland = Date.UTC(2026, 11, 1, 12);
    expect(openDailyNumbers(todayInBakerIsland - 1).earliest).toBe(4);
    expect(openDailyNumbers(todayInBakerIsland).earliest).toBe(5);
  });

  it("never opens a day before the first daily", () => {
    expect(openDailyNumbers(Date.UTC(2026, 10, 27, 1)).earliest).toBe(1);
  });

  it("uses round IDs that name only the day and slot", () => {
    expect(dailyRoundId(12, 3)).toBe("dota2:daily:12:3");
    expect(parseDailyRoundId("dota2:daily:12:3")).toEqual({ day: 12, slot: 3 });
    expect(parseDailyRoundId("dota2:daily:12:6")).toBeNull();
    expect(parseDailyRoundId("dota2:daily:0:1")).toBeNull();
    expect(parseDailyRoundId("dota2:7.41f:public:round:4")).toBeNull();
  });
});

describe("daily scoring", () => {
  it("costs one point for each extra clue", () => {
    expect(stagedRoundPoints(true, 1)).toBe(3);
    expect(stagedRoundPoints(true, 2)).toBe(2);
    expect(stagedRoundPoints(true, 3)).toBe(1);
    expect(stagedRoundPoints(false, 1)).toBe(0);
    expect(stagedRoundPoints(true, 4)).toBe(0);
  });

  it("scores Flashback years by closeness", () => {
    expect(flashbackYearPoints(2015, 2015)).toBe(3);
    expect(flashbackYearPoints(2014, 2015)).toBe(2);
    expect(flashbackYearPoints(2018, 2015)).toBe(1);
    expect(flashbackYearPoints(2019, 2015)).toBe(0);
  });

  it("scores prices by relative error and speed or range by distance", () => {
    expect(estimatePoints("item-price", 4_050, 4_050)).toBe(3);
    expect(estimatePoints("item-price", 4_250, 4_050)).toBe(3);
    expect(estimatePoints("item-price", 4_600, 4_050)).toBe(2);
    expect(estimatePoints("item-price", 5_200, 4_050)).toBe(1);
    expect(estimatePoints("item-price", 6_000, 4_050)).toBe(0);
    expect(estimatePoints("hero-move-speed", 310, 310)).toBe(3);
    expect(estimatePoints("hero-move-speed", 305, 310)).toBe(2);
    expect(estimatePoints("hero-move-speed", 300, 310)).toBe(1);
    expect(estimatePoints("hero-move-speed", 295, 310)).toBe(0);
    expect(estimatePoints("hero-attack-range", 550, 600)).toBe(2);
    expect(estimatePoints("unknown", 1, 1)).toBe(0);
  });

  it("accepts only six whole round scores from 0 to 3", () => {
    expect(isDailyPoints([3, 2, 1, 0, 3, 3])).toBe(true);
    expect(isDailyPoints([3, 2, 1, 0, 3])).toBe(false);
    expect(isDailyPoints([3, 2, 1, 0, 3, 4])).toBe(false);
    expect(isDailyPoints([3, 2, 1, 0, 3, 1.5])).toBe(false);
  });
});

describe("daily sharing and streaks", () => {
  it("shares marks and a total, never answers", () => {
    expect(dailyShareText(4, [3, 2, 1, 0, 3, 2], "https://queuearcade.com/daily")).toBe(
      `Queue Daily #4 11/${DAILY_MAX_POINTS}\n🟩🟨🟧⬛🟩🟨\nhttps://queuearcade.com/daily`,
    );
  });

  it("extends a streak only on the next day", () => {
    const first = nextDailyStreak(null, 10);
    expect(first).toEqual({ lastDay: 10, streak: 1, best: 1 });
    const second = nextDailyStreak(first, 11);
    expect(second).toEqual({ lastDay: 11, streak: 2, best: 2 });
    expect(nextDailyStreak(second, 11)).toBe(second);
    expect(nextDailyStreak(second, 13)).toEqual({ lastDay: 13, streak: 1, best: 2 });
  });

  it("keeps showing a streak until a whole day is missed", () => {
    const state = { lastDay: 11, streak: 2, best: 2 };
    expect(currentDailyStreak(state, 11)).toBe(2);
    expect(currentDailyStreak(state, 12)).toBe(2);
    expect(currentDailyStreak(state, 13)).toBe(0);
    expect(currentDailyStreak(null, 13)).toBe(0);
  });
});

describe("daily counters", () => {
  it("counts players through the stored metrics", () => {
    const players = [
      { points: [3, 3, 3, 0, 0, 1], playedYesterday: true, streak: 45 },
      { points: [0, 0, 0, 0, 0, 0], playedYesterday: false, streak: 1 },
      { points: [1, 2, 0, 0, 3, 3], playedYesterday: false, streak: 2 },
    ];
    const counts = {};
    for (const player of players) {
      const metrics = [
        ...player.points.flatMap((points, slot) => dailyRoundMetrics(slot, points)),
        ...dailyFinishMetrics(player),
      ];
      for (const metric of metrics) counts[metric] = (counts[metric] ?? 0) + 1;
    }
    const summary = summarizeDailyCounts(counts, 9);
    expect(summary.players).toBe(3);
    expect(summary.averageTotal).toBeCloseTo((10 + 0 + 9) / 3);
    expect(summary.beatShare).toBeCloseTo(1 / 3);
    expect(summary.slots[0]).toEqual({ answered: 3, scoredShare: 2 / 3 });
  });

  it("stores no value that could single out a player", () => {
    const metrics = new Set();
    for (let streak = 1; streak <= 1_000; streak += 1) {
      for (const playedYesterday of [false, true]) {
        for (const metric of dailyFinishMetrics({ points: [3, 3, 3, 3, 3, 3], playedYesterday, streak })) {
          metrics.add(metric);
        }
      }
    }
    expect(metrics.size).toBeLessThanOrEqual(40);
  });

  it("stores the same few counter names whatever the player answered", () => {
    const metrics = new Set();
    for (let pattern = 0; pattern < 4 ** DAILY_SLOTS.length; pattern += 1) {
      const points = DAILY_SLOTS.map((_, slot) => Math.floor(pattern / 4 ** slot) % 4);
      for (const streak of [1, 1_000]) {
        for (const metric of dailyFinishMetrics({ points, playedYesterday: pattern % 2 === 0, streak })) {
          metrics.add(metric);
        }
      }
      points.forEach((value, slot) => dailyRoundMetrics(slot, value).forEach((metric) => metrics.add(metric)));
    }
    expect(metrics.size).toBeLessThanOrEqual(60);
  });

  it("summarizes the day for the end screen", () => {
    const summary = summarizeDailyCounts(
      { finish: 4, "score:6": 1, "score:9": 2, "score:15": 1, "slot:0:3": 2, "slot:0:0": 2, "slot:5:1": 1 },
      9,
    );
    expect(summary.players).toBe(4);
    expect(summary.averageTotal).toBe(9.75);
    expect(summary.beatShare).toBe(0.25);
    expect(summary.slots[0]).toEqual({ answered: 4, scoredShare: 0.5 });
    expect(summary.slots[5]).toEqual({ answered: 1, scoredShare: 1 });
    expect(summary.slots[2]).toEqual({ answered: 0, scoredShare: null });
    expect(summarizeDailyCounts({}, 3)).toMatchObject({ players: 0, averageTotal: null, beatShare: null });
  });
});

describe("daily figures for /ops", async () => {
  const { dailyWindow, summarizeDailyFigures } = await import("../src/lib/alpha-ops");
  it("divides next-day finishers by the day before's finishers", () => {
    const counts = {
      1: { start: 12, finish: 10, "score:9": 10 },
      2: { start: 8, finish: 6, "finish:yesterday": 3, "score:12": 6 },
      3: { start: 4, finish: 4, "finish:yesterday": 3 },
    };
    const figures = summarizeDailyFigures(counts, 1, 3);
    expect(figures.days.map((day) => day.day)).toEqual([3, 2, 1]);
    expect(figures.days[1]).toMatchObject({ starts: 8, finishes: 6, backFromYesterday: 3, nextDayReturn: 0.3 });
    expect(figures.days[1].averageScore).toBe(12);
    expect(figures.days[2].nextDayReturn).toBeNull();
    expect(figures.nextDayReturn).toBe(6 / 16);
  });
  it("keeps open dates out of the denominator as the next Daily opens", () => {
    const counts = { 35: { finish: 10 }, 36: { finish: 10, "finish:yesterday": 2 }, 37: { finish: 10 } };
    for (const minute of ["09:59", "10:00"]) {
      const now = Date.parse(`2027-01-03T${minute}:00Z`);
      const range = dailyWindow(now);
      expect(range).toMatchObject({ firstDay: 9, closedThrough: 36 });
      const figures = summarizeDailyFigures(counts, range.firstDay, range.lastDay, range.closedThrough);
      expect(figures).toMatchObject({ returns: 2, previousFinishes: 10, nextDayReturn: 0.2 });
      expect(figures.days.find((day) => day.day === 37)).toMatchObject({ open: true, nextDayReturn: null });
    }
  });

  it("uses only pairs inside the selected four weeks, including the first day", () => {
    const now = Date.parse("2027-01-20T13:00:00Z");
    const range = dailyWindow(now, "2026-12-01");
    expect(range).toMatchObject({ firstDay: 5, closedThrough: 32, lastDay: 32 });
    const counts = {
      4: { finish: 5 },
      5: { finish: 3, "finish:yesterday": 3 },
      6: { finish: 1, "finish:yesterday": 1 },
      31: { finish: 5 },
      32: { finish: 3, "finish:yesterday": 2 },
      33: { finish: 2, "finish:yesterday": 2 },
    };
    expect(summarizeDailyFigures(counts, 5, 32)).toMatchObject({
      returns: 3,
      previousFinishes: 9,
      nextDayReturn: 3 / 9,
    });
    for (const invalid of ["2026-11-26", "2026-12-32", "2030-01-01", "oops"]) {
      expect(dailyWindow(now, invalid)).toEqual(dailyWindow(now));
    }
  });

  it("shows impossible counts without turning them into a rate or discarding them", () => {
    for (const finish of [0, 1]) {
      const figures = summarizeDailyFigures({ 1: { finish }, 2: { finish: 3, "finish:yesterday": 2 } }, 1, 3);
      expect(figures).toMatchObject({
        returns: 2,
        previousFinishes: finish + 3,
        inconsistent: true,
        nextDayReturn: null,
      });
      expect(figures.days[1]).toMatchObject({ inconsistent: true, nextDayReturn: null });
    }
  });
});
