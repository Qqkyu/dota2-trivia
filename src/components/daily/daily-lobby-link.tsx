"use client";

import { useLocale } from "@/i18n/provider";
import { DAILY_ARCADE_PATH } from "@/lib/arcade-navigation.mjs";
import { DAILY_MAX_POINTS, dailyTotal } from "@/lib/daily.mjs";
import { useDailyProgress } from "./daily-storage";

export function DailyLobbyLink({ className }: { className: string }) {
  const { t } = useLocale();
  const { progress } = useDailyProgress();
  const today = progress?.state.days[progress.today];
  const doneTotal = today?.finished ? dailyTotal(today.results.map((result) => result?.points ?? 0)) : null;

  return (
    <a href={DAILY_ARCADE_PATH} className={className} data-testid="daily-start">
      {doneTotal === null ? t("lobby.daily.play") : t("lobby.daily.done", { total: doneTotal, max: DAILY_MAX_POINTS })}
    </a>
  );
}
