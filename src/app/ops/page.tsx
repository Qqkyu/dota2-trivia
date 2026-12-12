import type { CSSProperties } from "react";
import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { cookies } from "next/headers";
import { Activity, AlertTriangle, ArrowLeft, BarChart3, Clock3, Gamepad2, RefreshCw, ShieldCheck } from "lucide-react";
import { SiteChrome } from "@/components/site-chrome";
import { SiteFooter } from "@/components/site-footer";
import { SteamSignIn } from "@/components/steam-sign-in";
import { getAlphaOpsSnapshot, type AlphaFormatSignal } from "@/lib/alpha-ops";
import { dailyDate, openDailyNumbers } from "@/lib/daily.mjs";
import { getUserBySession } from "@/lib/account-store";
import { DEFAULT_GAME_ID, GAME_CATALOGS } from "@/lib/game-catalogs";
import { isQuestionReviewer } from "@/lib/question-review";
import { ACCOUNT_SESSION_COOKIE, sessionTokenHash } from "@/lib/steam-auth.mjs";
import styles from "./ops.module.css";
import { firstPartyArtSrc } from "@/lib/steam-art.mjs";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Operations",
  description: "Private Queue Arcade health and player signals.",
  robots: { index: false, follow: false },
};

const SIGNAL_LABELS: Record<AlphaFormatSignal, string> = {
  collecting: "Collecting",
  healthy: "In range",
  "too-easy": "Too easy",
  "too-hard": "Too hard",
  reported: "Check reports",
};

function OpsGate({ state }: { state: "signed-out" | "denied" | "unavailable" }) {
  return (
    <SiteChrome current="ops">
      <main className={styles.gate} data-testid="ops-gate" data-access={state}>
        <section>
          {state === "unavailable" ? <AlertTriangle /> : <ShieldCheck />}
          <small>Private operations</small>
          <h1>
            {state === "signed-out"
              ? "Steam sign-in required."
              : state === "denied"
                ? "Reviewer access required."
                : "Operations data is temporarily unavailable."}
          </h1>
          <p>
            {state === "signed-out"
              ? "Use the Steam account allowlisted for question review."
              : state === "denied"
                ? "This page is limited to the Queue Arcade reviewer allowlist."
                : "The arcade is still playable. Try again once storage recovers."}
          </p>
          {state === "signed-out" && <SteamSignIn returnTo="/ops" className={styles.signIn} />}
          {state === "unavailable" && <Link href="/ops">Try again</Link>}
        </section>
      </main>
    </SiteChrome>
  );
}

export default async function OpsPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const cookieStore = await cookies();
  const token = cookieStore.get(ACCOUNT_SESSION_COOKIE)?.value;
  const user = token ? await getUserBySession(sessionTokenHash(token)).catch(() => null) : null;
  if (!user) return <OpsGate state="signed-out" />;
  if (!isQuestionReviewer(user)) return <OpsGate state="denied" />;

  const { from } = await searchParams;
  const snapshot = await getAlphaOpsSnapshot(from).catch(() => null);
  if (!snapshot) return <OpsGate state="unavailable" />;
  const { sessions, daily } = snapshot;
  const maxDailyRounds = Math.max(1, ...sessions.daily.map((day) => day.rounds));
  const catalog = GAME_CATALOGS[DEFAULT_GAME_ID];

  return (
    <main className={styles.shell} data-testid="ops-dashboard" data-access="granted">
      <header className={styles.header}>
        <Link href="/" className={styles.brand}>
          <span>
            <Image src={firstPartyArtSrc(catalog.logoUrl)} alt="" width={28} height={28} unoptimized />
          </span>
          <span>
            <strong>Queue Arcade</strong>
            <small>Operations</small>
          </span>
        </Link>
        <div className={styles.headerActions}>
          <Link href="/calibration">
            <BarChart3 />
            Question stats
          </Link>
          <Link href="/ops">
            <RefreshCw />
            Refresh
          </Link>
          <Link href="/">
            <ArrowLeft />
            Arcade
          </Link>
        </div>
      </header>

      <section className={styles.hero}>
        <span>
          <Activity /> Live activity
        </span>
        <h1>Arcade activity</h1>
        <p>Anonymous visits from the last {sessions.windowDays} days. Format health uses current question revisions.</p>
      </section>

      <section className={styles.stats} aria-label="Operations overview">
        <article>
          <Gamepad2 />
          <span>Playing now</span>
          <strong>{snapshot.activePlayers}</strong>
          <small>45-second room pulse</small>
        </article>
        <article>
          <Clock3 />
          <span>Visits</span>
          <strong>{sessions.sessions.toLocaleString("en-US")}</strong>
          <small>{sessions.averageMinutes} min average</small>
        </article>
        <article>
          <BarChart3 />
          <span>Rounds / visit</span>
          <strong>{sessions.roundsPerSession}</strong>
          <small>{sessions.rounds.toLocaleString("en-US")} total rounds</small>
        </article>
      </section>

      <section className={styles.grid}>
        <article className={styles.activityPanel}>
          <header>
            <span>14-day activity</span>
            <strong>{sessions.accuracy}% answer accuracy</strong>
          </header>
          <div className={styles.chart} role="list" aria-label="Rounds by day">
            {sessions.daily.map((day) => {
              const summary = `${day.rounds} ${day.rounds === 1 ? "round" : "rounds"}, ${day.sessions} ${day.sessions === 1 ? "visit" : "visits"}`;
              return (
                <div
                  key={day.date}
                  role="listitem"
                  tabIndex={0}
                  aria-label={`${day.date}: ${summary}`}
                  title={`${day.date}: ${summary}`}
                >
                  <span
                    aria-hidden="true"
                    style={{ "--bar-height": `${Math.max(4, (day.rounds / maxDailyRounds) * 100)}%` } as CSSProperties}
                  />
                  <small>{day.date.slice(5)}</small>
                  <strong className={styles.chartValue}>{summary}</strong>
                </div>
              );
            })}
          </div>
        </article>
      </section>

      <section className={styles.formatPanel}>
        <header>
          <div>
            <span>Format health</span>
            <small>20 answers before a difficulty call</small>
          </div>
          <strong>{catalog.contentLabel}</strong>
        </header>
        <div className={styles.formatTable} role="table" aria-label="Round format health" tabIndex={0}>
          <div className={styles.formatHeader} role="row">
            <span role="columnheader">Round format</span>
            <span role="columnheader">Answers</span>
            <span role="columnheader">Accuracy</span>
            <span role="columnheader">Reports</span>
            <span role="columnheader">Signal</span>
          </div>
          {snapshot.formats.map((format) => (
            <div className={styles.formatRow} key={format.format} role="row" data-signal={format.signal}>
              <strong role="cell">{format.label}</strong>
              <span role="cell">{format.answers.toLocaleString("en-US")}</span>
              <span role="cell">{format.answers ? `${format.accuracy}%` : "—"}</span>
              <span role="cell">
                {format.reports} <small>{format.answers ? `· ${format.reportRate}%` : ""}</small>
              </span>
              <em role="cell">{SIGNAL_LABELS[format.signal]}</em>
            </div>
          ))}
        </div>
      </section>

      <section className={styles.formatPanel} data-testid="ops-daily">
        <header className={styles.dailyHeader}>
          <div>
            <span>Queue Daily</span>
            <small>
              Browsers reporting a finish two days in a row, divided by finishes on the first day of each pair.
            </small>
            <small>
              {daily.completeDays ? `${dailyDate(daily.firstDay)} to ${dailyDate(daily.closedThrough)} · ` : ""}
              {daily.completeDays} of 28 days closed. Open days are excluded.
            </small>
          </div>
          <strong data-testid="ops-daily-return">
            {daily.returns} / {daily.previousFinishes} ·{" "}
            {daily.inconsistent
              ? "Inconsistent counts"
              : daily.nextDayReturn === null
                ? "—"
                : `${Math.round(daily.nextDayReturn * 100)}%`}
          </strong>
        </header>
        <form action="/ops" className={styles.dailyRange}>
          <label>
            Four weeks from{" "}
            <input
              key={daily.start ?? "latest"}
              type="date"
              name="from"
              min={dailyDate(1)}
              max={dailyDate(openDailyNumbers(snapshot.generatedAt).latest)}
              defaultValue={daily.start ? dailyDate(daily.start) : ""}
              required
            />
          </label>
          <button type="submit">Show range</button>
          {daily.start && <Link href="/ops">Latest 28 days</Link>}
        </form>
        <div className={styles.formatTable} role="table" aria-label="Queue Daily by day" tabIndex={0}>
          <div className={styles.formatHeader} role="row">
            <span role="columnheader">Daily</span>
            <span role="columnheader">Started</span>
            <span role="columnheader">Finished</span>
            <span role="columnheader">Previous-day returns</span>
            <span role="columnheader">Average score</span>
          </div>
          {daily.days
            .filter((day) => day.starts || day.finishes || day.backFromYesterday || day.yesterdayFinishes)
            .map((day) => (
              <div className={styles.formatRow} key={day.day} role="row">
                <strong role="cell">
                  #{day.day} · {dailyDate(day.day)} {day.open && <small>Open</small>}
                </strong>
                <span role="cell">{day.starts.toLocaleString("en-US")}</span>
                <span role="cell">{day.finishes.toLocaleString("en-US")}</span>
                <span role="cell">
                  {day.yesterdayFinishes === null ? "—" : `${day.backFromYesterday} / ${day.yesterdayFinishes}`}
                  <small>
                    {day.inconsistent
                      ? " · Inconsistent"
                      : day.nextDayReturn === null
                        ? ""
                        : ` · ${Math.round(day.nextDayReturn * 100)}%`}
                  </small>
                </span>
                <em role="cell">{day.averageScore === null ? "—" : `${day.averageScore.toFixed(1)} / 18`}</em>
              </div>
            ))}
        </div>
      </section>

      <footer>
        <ShieldCheck /> Session rows contain salted hashes and small aggregates only, then expire after{" "}
        {snapshot.retentionDays} days. Individual answers are not shown here.
      </footer>
      <SiteFooter current="ops" />
    </main>
  );
}
