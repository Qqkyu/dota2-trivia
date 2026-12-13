import { useCallback, useEffect, useState } from "react";
import { safeBrowserStorage } from "@/lib/browser-storage.mjs";
import { DAILY_SLOTS, dailyNumberForDate, nextDailyStreak } from "@/lib/daily.mjs";
import type { DailyRoundPayload } from "@/lib/daily-types";

const DAILY_STORAGE_KEY = "queue-arcade:daily:v1";
const KEPT_DAYS = 3;

interface DailySlotResult {
  points: number;
  correct: boolean;
  answer: { answerIndex?: number; answerKey?: string; value?: number };
  round: DailyRoundPayload;
}

interface DailyDayState {
  stages: number[];
  results: Array<DailySlotResult | null>;
  finished: boolean;
}

interface DailyStreak {
  lastDay: number;
  streak: number;
  best: number;
}

export interface DailyState {
  version: 1;
  streak: DailyStreak | null;
  days: Record<string, DailyDayState>;
}

export function emptyDay(): DailyDayState {
  return { stages: DAILY_SLOTS.map(() => 1), results: DAILY_SLOTS.map(() => null), finished: false };
}

function isDayState(value: unknown): value is DailyDayState {
  if (!value || typeof value !== "object") return false;
  const day = value as Partial<DailyDayState>;
  return (
    Array.isArray(day.stages) &&
    day.stages.length === DAILY_SLOTS.length &&
    Array.isArray(day.results) &&
    day.results.length === DAILY_SLOTS.length &&
    typeof day.finished === "boolean"
  );
}

function readDailyState(): DailyState {
  try {
    const raw = safeBrowserStorage("local").getItem(DAILY_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<DailyState>) : null;
    if (!parsed || parsed.version !== 1) return { version: 1, streak: null, days: {} };
    const streak =
      parsed.streak && Number.isInteger(parsed.streak.lastDay) && Number.isInteger(parsed.streak.streak)
        ? parsed.streak
        : null;
    const days = Object.fromEntries(
      Object.entries(parsed.days ?? {}).filter((entry): entry is [string, DailyDayState] => isDayState(entry[1])),
    );
    return { version: 1, streak, days };
  } catch {
    return { version: 1, streak: null, days: {} };
  }
}

export interface DailyMove {
  slot: number;
  stage: number;
  result?: DailySlotResult;
}

function withDailyTransaction<T>(commit: () => T) {
  return new Promise<T>((resolve, reject) => {
    const request = indexedDB.open("queue-arcade-daily-lock", 1);
    const timeout = window.setTimeout(unavailable, 2000);
    let expired = false;
    function unavailable() {
      expired = true;
      window.clearTimeout(timeout);
      reject(new Error("Daily lock unavailable"));
    }
    request.onupgradeneeded = () => request.result.createObjectStore("lock");
    request.onblocked = request.onerror = unavailable;
    request.onsuccess = () => {
      const database = request.result;
      try {
        if (expired) return;
        const transaction = database.transaction("lock", "readwrite");
        transaction.onabort = unavailable;
        transaction.objectStore("lock").get(0).onsuccess = () => {
          if (expired) return;
          window.clearTimeout(timeout);
          try {
            resolve(commit());
          } catch (error) {
            reject(error);
          }
        };
      } catch {
        unavailable();
      } finally {
        database.close();
      }
    };
  });
}

export async function saveDailyMove(today: number, move?: DailyMove) {
  let entered = false;
  function commit() {
    entered = true;
    const currentDay = dailyNumberForDate();
    if (currentDay !== today && !(move?.result && currentDay === today + 1)) return null;
    const state = readDailyState();
    const day = state.days[today] ?? emptyDay();
    if (day.finished) return null;
    if (move) {
      const { slot, stage, result } = move;
      if (day.results.indexOf(null) !== slot || day.stages[slot] !== stage) return null;
      if (result) day.results[slot] = result;
      else day.stages[slot] += 1;
    } else if (day.results.includes(null)) return null;

    const playedYesterday = state.streak?.lastDay === today - 1;
    day.finished = !day.results.includes(null);
    if (day.finished && (!state.streak || state.streak.lastDay < today)) {
      state.streak = nextDailyStreak(state.streak, today);
    }
    state.days[today] = day;
    for (const key of Object.keys(state.days)) {
      if (Number(key) <= currentDay - KEPT_DAYS) delete state.days[key];
    }
    safeBrowserStorage("local").setItem(DAILY_STORAGE_KEY, JSON.stringify(state));
    const finish = day.finished
      ? {
          day: today,
          points: day.results.map((entry) => entry?.points ?? 0),
          playedYesterday,
          streak: state.streak?.streak ?? 1,
        }
      : null;
    return { finish };
  }

  try {
    if (navigator.locks) return await navigator.locks.request(DAILY_STORAGE_KEY, commit);
  } catch (error) {
    if (entered || !(error instanceof DOMException) || error.name !== "SecurityError") throw error;
  }
  try {
    return await withDailyTransaction(commit);
  } catch (error) {
    if (entered) throw error;
    return commit();
  }
}

export function msUntilLocalMidnight(now = new Date()) {
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return midnight.getTime() - now.getTime();
}

export function useDailyProgress() {
  const [progress, setProgress] = useState<{ today: number; state: DailyState } | null>(null);
  const refresh = useCallback(() => setProgress({ today: dailyNumberForDate(), state: readDailyState() }), []);
  useEffect(() => {
    let timer: number;
    const sync = () => {
      refresh();
      window.clearTimeout(timer);
      timer = window.setTimeout(sync, msUntilLocalMidnight());
    };
    const storage = (event: StorageEvent) => {
      if (event.key === DAILY_STORAGE_KEY || event.key === null) sync();
    };
    timer = window.setTimeout(sync, 0);
    window.addEventListener("storage", storage);
    window.addEventListener("pageshow", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("storage", storage);
      window.removeEventListener("pageshow", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [refresh]);
  return { progress, refresh };
}
