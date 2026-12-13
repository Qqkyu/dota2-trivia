import { ALPHA_SESSION_RETENTION_DAYS, summarizeAlphaSessions } from "@/lib/alpha-analytics.mjs";
import { getAlphaSummary, getDailyCounts } from "@/lib/alpha-store";
import { DAILY_MAX_POINTS, dailyDate, dailyNumberForDate, openDailyNumbers } from "@/lib/daily.mjs";
import { PUBLIC_ARCADE_MODE, PUBLIC_ROUND_FORMATS, roundFormatForQuestion } from "@/lib/arcade-games.mjs";
import { getCalibrationSnapshot } from "@/lib/calibration-data";
import { DEFAULT_GAME_ID } from "@/lib/game-catalogs";
import { publicRoomFor } from "@/lib/public-rooms";
import { getRoomPresence } from "@/lib/room-presence.mjs";

const FORMAT_LABELS: Record<string, string> = {
  "classic-ability-values": "Ability values",
  "classic-hero-stats": "Hero stats",
  "classic-item-prices": "Item prices",
  "shopkeeper-builds": "Shopkeeper builds",
  "shopkeeper-paths": "Shopkeeper paths",
  "spell-link": "Spell Link",
  "fogged-vision": "Fogged Vision",
  "echo-hunt": "Echo Hunt",
  soundcheck: "Soundcheck",
  "quote-hunt": "Quote Hunt",
  "aghanim-upgrades": "Aghanim's Lab",
  "value-order": "Order Up",
  flashback: "Flashback",
};

export type AlphaFormatSignal = "collecting" | "healthy" | "too-easy" | "too-hard" | "reported";

interface AlphaFormatHealth {
  format: string;
  label: string;
  answers: number;
  correct: number;
  accuracy: number;
  reports: number;
  reportRate: number;
  signal: AlphaFormatSignal;
}

const DAILY_OPS_WINDOW_DAYS = 28;

export function dailyWindow(now: number, from?: string) {
  const { earliest, latest } = openDailyNumbers(now);
  const selected =
    typeof from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(from) ? dailyNumberForDate(new Date(`${from}T12:00:00`)) : 0;
  const start = selected >= 1 && selected <= latest && dailyDate(selected) === from ? selected : null;
  const firstDay = start ?? Math.max(1, earliest - DAILY_OPS_WINDOW_DAYS);
  const lastDay = start ? Math.min(latest, firstDay + DAILY_OPS_WINDOW_DAYS - 1) : latest;
  return { firstDay, lastDay, closedThrough: Math.min(lastDay, earliest - 1), start };
}

export function summarizeDailyFigures(
  counts: Record<number, Record<string, number>>,
  firstDay: number,
  lastDay: number,
  closedThrough = lastDay,
) {
  const days = [];
  let returns = 0;
  let previousFinishes = 0;
  let inconsistent = false;
  for (let day = lastDay; day >= firstDay; day -= 1) {
    const today = counts[day] ?? {};
    const finishes = today.finish ?? 0;
    const backFromYesterday = today["finish:yesterday"] ?? 0;
    let scored = 0;
    for (let score = 0; score <= DAILY_MAX_POINTS; score += 1) scored += score * (today[`score:${score}`] ?? 0);
    const open = day > closedThrough;
    const yesterdayFinishes = day > firstDay ? (counts[day - 1]?.finish ?? 0) : null;
    const invalid = yesterdayFinishes !== null && backFromYesterday > Math.min(yesterdayFinishes, finishes);
    if (!open && yesterdayFinishes !== null) {
      returns += backFromYesterday;
      previousFinishes += yesterdayFinishes;
      inconsistent ||= invalid;
    }
    days.push({
      day,
      starts: today.start ?? 0,
      finishes,
      open,
      backFromYesterday,
      yesterdayFinishes,
      inconsistent: invalid,
      nextDayReturn: !open && !invalid && yesterdayFinishes ? backFromYesterday / yesterdayFinishes : null,
      averageScore: finishes ? scored / finishes : null,
    });
  }
  return {
    days,
    firstDay,
    closedThrough,
    returns,
    previousFinishes,
    inconsistent,
    completeDays: Math.max(0, closedThrough - firstDay + 1),
    nextDayReturn: !inconsistent && previousFinishes ? returns / previousFinishes : null,
  };
}

export interface AlphaOpsSnapshot {
  generatedAt: number;
  retentionDays: number;
  activePlayers: number;
  sessions: ReturnType<typeof summarizeAlphaSessions>;
  formats: AlphaFormatHealth[];
  daily: ReturnType<typeof summarizeDailyFigures> & { start: number | null };
}

function formatSignal(answers: number, accuracy: number, reports: number, reportRate: number): AlphaFormatSignal {
  if (answers < 20) return "collecting";
  if (reports >= 2 && reportRate >= 2) return "reported";
  if (accuracy >= 85) return "too-easy";
  if (accuracy <= 35) return "too-hard";
  return "healthy";
}

export async function getAlphaOpsSnapshot(from?: string): Promise<AlphaOpsSnapshot> {
  const now = Date.now();
  const [sessions, calibration] = await Promise.all([getAlphaSummary(now), getCalibrationSnapshot(DEFAULT_GAME_ID)]);
  const grouped = new Map(
    PUBLIC_ROUND_FORMATS.map((format) => [
      format,
      { format, label: FORMAT_LABELS[format] ?? format, answers: 0, correct: 0, reports: 0 },
    ]),
  );

  for (const record of calibration.records) {
    const format = roundFormatForQuestion(record);
    if (!format) continue;
    const aggregate = grouped.get(format);
    if (!aggregate) continue;
    aggregate.answers += record.total;
    aggregate.correct += record.correct;
    aggregate.reports += record.reportTotal;
  }

  const formats = [...grouped.values()].map((format): AlphaFormatHealth => {
    const accuracy = format.answers ? Math.round((format.correct / format.answers) * 100) : 0;
    const reportRate = format.answers ? Math.round((format.reports / format.answers) * 1_000) / 10 : 0;
    return {
      ...format,
      accuracy,
      reportRate,
      signal: formatSignal(format.answers, accuracy, format.reports, reportRate),
    };
  });

  const room = publicRoomFor({ gameId: DEFAULT_GAME_ID, mode: PUBLIC_ARCADE_MODE, filter: "Mixed" });
  const { firstDay, lastDay, closedThrough, start } = dailyWindow(now, from);
  const dailyCounts = await getDailyCounts(firstDay, lastDay);
  return {
    generatedAt: now,
    retentionDays: ALPHA_SESSION_RETENTION_DAYS,
    activePlayers: getRoomPresence(room.id, now),
    sessions,
    formats,
    daily: { ...summarizeDailyFigures(dailyCounts, firstDay, lastDay, closedThrough), start },
  };
}
