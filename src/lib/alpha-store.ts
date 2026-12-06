import { withExistingAccount } from "@/lib/account-store";
import { ALPHA_SESSION_RETENTION_DAYS, type summarizeAlphaSessions } from "@/lib/alpha-analytics.mjs";
import { configuredPostgres, databasePool, databaseTransaction } from "@/lib/database-client";
import { ensureDatabaseSchema } from "@/lib/database-schema.mjs";
import { dailyDate } from "@/lib/daily.mjs";
import { anonymousVoterHash } from "@/lib/voter-hash";

interface AlphaSessionIdentity {
  sessionId: string;
  voterId: string;
}

export interface AlphaSessionKey {
  sessionHash: string;
  visitorHash: string;
  userId: string | null;
}

export type AlphaIdentity = AlphaSessionIdentity | AlphaSessionKey;

export interface AlphaStoreHealth {
  backend: "postgres";
  ok: true;
  retentionDays: number;
}

type Numeric = number | string;

export function alphaSessionKey(identity: AlphaIdentity): AlphaSessionKey {
  if ("sessionHash" in identity) return identity;
  const sessionHash = anonymousVoterHash("alpha-session", identity.sessionId);
  return { userId: null, sessionHash, visitorHash: sessionHash };
}

function alphaRoundKey(sessionHash: string, roundId: string) {
  return `r1_${anonymousVoterHash("alpha-round", `${sessionHash}:${roundId}`)}`;
}

function ensureSchema() {
  return ensureDatabaseSchema(databasePool());
}

async function withSessionOwner<T>(identity: AlphaIdentity, operation: () => Promise<T>) {
  const { userId } = alphaSessionKey(identity);
  return userId ? withExistingAccount(userId, operation) : operation();
}

export async function getAlphaStoreHealth(): Promise<AlphaStoreHealth> {
  await ensureSchema();
  await configuredPostgres()`SELECT 1 AS healthy`;
  return { backend: "postgres", ok: true, retentionDays: ALPHA_SESSION_RETENTION_DAYS };
}

export async function recordAlphaSessionStart(identity: AlphaIdentity, at: number) {
  return withSessionOwner(identity, async () => {
    await ensureSchema();
    const { sessionHash, visitorHash, userId } = alphaSessionKey(identity);
    await configuredPostgres()`
      INSERT INTO queue_arcade_alpha_sessions (
        session_hash, visitor_hash, user_id, started_at, last_seen_at, finished_at, rounds_answered, correct_answers
      )
      VALUES (${sessionHash}, ${visitorHash}, ${userId}, ${at}, ${at}, NULL, 0, 0)
      ON CONFLICT (session_hash) DO UPDATE SET
        started_at = LEAST(queue_arcade_alpha_sessions.started_at, EXCLUDED.started_at),
        last_seen_at = GREATEST(queue_arcade_alpha_sessions.last_seen_at, EXCLUDED.last_seen_at)
    `;
  });
}

export async function recordAlphaSessionRound(identity: AlphaIdentity, correct: boolean, at: number, roundId?: string) {
  return withSessionOwner(identity, async () => {
    await ensureSchema();
    return databaseTransaction(async (sql) => {
      const { sessionHash, visitorHash, userId } = alphaSessionKey(identity);
      await sql`
        INSERT INTO queue_arcade_alpha_sessions (
          session_hash, visitor_hash, user_id, started_at, last_seen_at, finished_at, rounds_answered, correct_answers
        )
        VALUES (${sessionHash}, ${visitorHash}, ${userId}, ${at}, ${at}, NULL, 0, 0)
        ON CONFLICT (session_hash) DO NOTHING
      `;
      if (roundId) {
        const inserted = await sql`
          INSERT INTO queue_arcade_alpha_round_events (session_hash, round_id)
          VALUES (${sessionHash}, ${alphaRoundKey(sessionHash, roundId)})
          ON CONFLICT DO NOTHING RETURNING round_id
        `;
        if (!inserted.length) return;
      }
      await sql`
        UPDATE queue_arcade_alpha_sessions
        SET last_seen_at = GREATEST(last_seen_at, ${at}),
          rounds_answered = rounds_answered + 1,
          correct_answers = correct_answers + ${Number(correct)}
        WHERE session_hash = ${sessionHash}
      `;
    });
  });
}

export async function recordAlphaSessionFinish(identity: AlphaIdentity, at: number) {
  return withSessionOwner(identity, async () => {
    await ensureSchema();
    const { sessionHash, visitorHash, userId } = alphaSessionKey(identity);
    await configuredPostgres()`
      INSERT INTO queue_arcade_alpha_sessions (
        session_hash, visitor_hash, user_id, started_at, last_seen_at, finished_at, rounds_answered, correct_answers
      )
      VALUES (${sessionHash}, ${visitorHash}, ${userId}, ${at}, ${at}, ${at}, 0, 0)
      ON CONFLICT (session_hash) DO UPDATE SET
        last_seen_at = GREATEST(queue_arcade_alpha_sessions.last_seen_at, EXCLUDED.last_seen_at),
        finished_at = GREATEST(COALESCE(queue_arcade_alpha_sessions.finished_at, 0), EXCLUDED.finished_at)
    `;
  });
}

export async function deleteAlphaVisitor(voterId: string) {
  await ensureSchema();
  const visitorHash = anonymousVoterHash("alpha-visitor", voterId);
  const rows = await configuredPostgres()<Array<{ session_hash: string }>>`
    DELETE FROM queue_arcade_alpha_sessions
    WHERE visitor_hash = ${visitorHash}
    RETURNING session_hash
  `;
  return rows.length;
}

export async function getAlphaSummary(now = Date.now()): Promise<ReturnType<typeof summarizeAlphaSessions>> {
  await ensureSchema();
  const since = now - ALPHA_SESSION_RETENTION_DAYS * 86_400_000;
  const dailyStart = new Date(now);
  dailyStart.setUTCHours(0, 0, 0, 0);
  dailyStart.setUTCDate(dailyStart.getUTCDate() - 13);
  interface SummaryRow {
    sessions: Numeric;
    players: Numeric;
    returning_players: Numeric;
    rounds: Numeric;
    correct: Numeric;
    duration: Numeric;
    daily: Array<{ day: Numeric; sessions: Numeric; players: Numeric; rounds: Numeric }>;
  }
  const rows = await configuredPostgres()<SummaryRow[]>`
    WITH eligible AS (
      SELECT * FROM queue_arcade_alpha_sessions
      WHERE started_at >= ${since} AND started_at <= ${now + 60_000}
    ), visitors AS (
      SELECT visitor_hash, COUNT(*) AS visits FROM eligible GROUP BY visitor_hash
    ), days AS (
      SELECT FLOOR(started_at / 86400000.0) * 86400000 AS day,
        COUNT(*) AS sessions, COUNT(DISTINCT visitor_hash) AS players,
        COALESCE(SUM(rounds_answered), 0) AS rounds
      FROM eligible WHERE started_at >= ${dailyStart.getTime()}
      GROUP BY day
    )
    SELECT COUNT(*) AS sessions,
      (SELECT COUNT(*) FROM visitors) AS players,
      (SELECT COUNT(*) FROM visitors WHERE visits > 1) AS returning_players,
      COALESCE(SUM(rounds_answered), 0) AS rounds,
      COALESCE(SUM(correct_answers), 0) AS correct,
      COALESCE(SUM(LEAST(86400000, GREATEST(0,
        GREATEST(last_seen_at, COALESCE(finished_at, started_at)) - started_at))), 0) AS duration,
      COALESCE((SELECT json_agg(days ORDER BY day) FROM days), '[]'::json) AS daily
    FROM eligible
  `;
  const row = rows[0];
  const sessions = Number(row.sessions);
  const players = Number(row.players);
  const returningPlayers = Number(row.returning_players);
  const rounds = Number(row.rounds);
  const correct = Number(row.correct);
  const daily = new Map(row.daily.map((day) => [Number(day.day), day]));
  return {
    windowDays: ALPHA_SESSION_RETENTION_DAYS,
    sessions,
    players,
    returningPlayers,
    returnRate: players ? Math.round((returningPlayers / players) * 100) : 0,
    rounds,
    correct,
    accuracy: rounds ? Math.round((correct / rounds) * 100) : 0,
    roundsPerSession: sessions ? Math.round((rounds / sessions) * 10) / 10 : 0,
    averageMinutes: sessions ? Math.round((Number(row.duration) / sessions / 60000) * 10) / 10 : 0,
    daily: Array.from({ length: 14 }, (_, index) => {
      const timestamp = dailyStart.getTime() + index * 86_400_000;
      const day = daily.get(timestamp);
      return {
        date: new Date(timestamp).toISOString().slice(0, 10),
        sessions: Number(day?.sessions ?? 0),
        players: Number(day?.players ?? 0),
        rounds: Number(day?.rounds ?? 0),
      };
    }),
  };
}

export async function recordDailyCounts(day: number, metrics: string[]) {
  await ensureSchema();
  if (!metrics.length) return;
  await databaseTransaction(async (sql) => {
    for (const metric of metrics) {
      await sql`
        INSERT INTO queue_arcade_daily_counts (day, metric, count)
        VALUES (${day}, ${metric}, 1)
        ON CONFLICT (day, metric) DO UPDATE SET count = queue_arcade_daily_counts.count + 1
      `;
    }
  });
}

export async function getDailyCounts(
  firstDay: number,
  lastDay: number,
): Promise<Record<number, Record<string, number>>> {
  await ensureSchema();
  const rows = await configuredPostgres()<Array<{ day: number; metric: string; count: Numeric }>>`
    SELECT day, metric, count FROM queue_arcade_daily_counts
    WHERE day BETWEEN ${firstDay} AND ${lastDay}
  `;
  const counts: Record<number, Record<string, number>> = {};
  for (const row of rows) (counts[row.day] ??= {})[row.metric] = Number(row.count);
  return counts;
}

export interface MonthlyTraffic {
  month: string;
  visits: number;
  rounds: number;
  arcade: { visits: number; rounds: number; firstDay: string | null; lastDay: string | null };
  daily: { plays: number; rounds: number };
}

export async function getMonthlyTraffic(): Promise<MonthlyTraffic[]> {
  await ensureSchema();
  const sql = configuredPostgres();
  const [arcadeRows, dailyRows] = await Promise.all([
    sql<Array<{ month: string; first_day: string; last_day: string; visits: Numeric; rounds: Numeric }>>`
      SELECT to_char(day, 'YYYY-MM') AS month,
        to_char(MIN(day), 'YYYY-MM-DD') AS first_day, to_char(MAX(day), 'YYYY-MM-DD') AS last_day,
        SUM(visits) AS visits, SUM(rounds) AS rounds
      FROM queue_arcade_traffic_days
      GROUP BY month
    `,
    sql<Array<{ day: number; plays: Numeric; rounds: Numeric }>>`
      SELECT day,
        COALESCE(SUM(count) FILTER (WHERE metric = 'start'), 0) AS plays,
        COALESCE(SUM(count) FILTER (WHERE left(metric, 5) = 'slot:'), 0) AS rounds
      FROM queue_arcade_daily_counts
      GROUP BY day
    `,
  ]);
  const months = new Map<string, MonthlyTraffic>();
  const monthFor = (month: string) => {
    let entry = months.get(month);
    if (!entry) {
      entry = {
        month,
        visits: 0,
        rounds: 0,
        arcade: { visits: 0, rounds: 0, firstDay: null, lastDay: null },
        daily: { plays: 0, rounds: 0 },
      };
      months.set(month, entry);
    }
    return entry;
  };
  for (const row of arcadeRows) {
    monthFor(row.month).arcade = {
      visits: Number(row.visits),
      rounds: Number(row.rounds),
      firstDay: row.first_day,
      lastDay: row.last_day,
    };
  }
  for (const row of dailyRows) {
    const { daily } = monthFor(dailyDate(row.day).slice(0, 7));
    daily.plays += Number(row.plays);
    daily.rounds += Number(row.rounds);
  }
  return [...months.values()]
    .map((entry) => ({
      ...entry,
      visits: entry.arcade.visits + entry.daily.plays,
      rounds: entry.arcade.rounds + entry.daily.rounds,
    }))
    .sort((left, right) => left.month.localeCompare(right.month));
}
