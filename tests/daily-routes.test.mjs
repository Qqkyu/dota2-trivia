import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const store = vi.hoisted(() => ({ counts: {}, failWrites: false, logged: [] }));

vi.mock("../src/lib/alpha-store", () => ({
  recordDailyCounts: async (day, metrics) => {
    if (store.failWrites) throw new Error("test storage fault");
    const counts = (store.counts[day] ??= {});
    for (const metric of metrics) counts[metric] = (counts[metric] ?? 0) + 1;
  },
  getDailyCounts: async (firstDay, lastDay) => {
    const result = {};
    for (let day = firstDay; day <= lastDay; day += 1) {
      if (store.counts[day]) result[day] = { ...store.counts[day] };
    }
    return result;
  },
}));
vi.mock("../src/lib/server-diagnostics", () => ({
  logServerError: (event) => store.logged.push(event),
}));
vi.mock("../src/components/daily/daily-arcade", () => ({ DailyArcade: () => null }));
vi.mock("../src/components/site-chrome", () => ({ SiteChrome: () => null }));

import { POST as answerDaily } from "../src/app/api/daily/answer/route.ts";
import { POST as finishDaily } from "../src/app/api/daily/finish/route.ts";
import { GET as readSummary } from "../src/app/api/daily/summary/route.ts";
import DailyPage from "../src/app/daily/page.tsx";
import { DailyArcade } from "../src/components/daily/daily-arcade";
import { summarizeDailyFigures } from "../src/lib/alpha-ops";
import { openDailyNumbers } from "../src/lib/daily.mjs";

const origin = "https://arcade.example";

function post(path, body, headers = {}) {
  return new NextRequest(`${origin}${path}`, {
    method: "POST",
    headers: { origin, "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function finish(day, player) {
  return finishDaily(
    post(
      "/api/daily/finish",
      { day, points: [3, 2, 1, 0, 3, 2], playedYesterday: true, streak: 4, ...player.body },
      player.headers,
    ),
  );
}

const players = [
  {
    body: { playerId: "guest-first-player", sessionId: "session-first" },
    headers: { "x-real-ip": "192.0.2.10", cookie: "queue_arcade_session=first-cookie" },
  },
  {
    body: { playerId: "guest-second-player", sessionId: "session-second" },
    headers: { "x-real-ip": "192.0.2.11", cookie: "queue_arcade_session=second-cookie" },
  },
];

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("ARCADE_APP_URL", origin);
  vi.stubEnv("ARCADE_TRUST_PROXY", "x-real-ip");
  store.counts = {};
  store.failWrites = false;
  store.logged = [];
  globalThis.__queueArcadeRateLimits?.clear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("daily finish", () => {
  it("counts a next-day return and stores the same counts for every player with the same result", async () => {
    const { earliest: day } = openDailyNumbers();
    expect((await finish(day, players[0])).status).toBe(200);
    const afterOne = structuredClone(store.counts);
    expect((await finish(day, players[1])).status).toBe(200);

    expect(Object.keys(store.counts)).toEqual([String(day)]);
    const doubled = Object.fromEntries(Object.entries(afterOne[day]).map(([metric, count]) => [metric, count * 2]));
    expect(store.counts[day]).toEqual(doubled);
    expect(Object.values(store.counts[day]).every(Number.isInteger)).toBe(true);
    expect(summarizeDailyFigures(store.counts, day, day).days[0]).toMatchObject({
      finishes: 2,
      backFromYesterday: 2,
    });
    const stored = JSON.stringify(store.counts);
    for (const player of players) {
      for (const value of [...Object.values(player.body), ...Object.values(player.headers)]) {
        expect(stored).not.toContain(value);
      }
    }
  });
});

describe("daily summary", () => {
  it("returns today's figures without counting the player again", async () => {
    const { earliest: day } = openDailyNumbers();
    const finished = await (await finish(day, players[0])).json();
    const before = structuredClone(store.counts);
    for (let read = 0; read < 3; read += 1) {
      const response = await readSummary(new NextRequest(`${origin}/api/daily/summary?day=${day}&total=11`));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual(finished);
    }
    expect(store.counts).toEqual(before);
  });
});

describe("daily answer", () => {
  it("still grades the answer when the count cannot be stored, and logs the failure", async () => {
    const { earliest: day } = openDailyNumbers();
    store.failWrites = true;
    const response = await answerDaily(
      post("/api/daily/answer", { day, slot: 0, stage: 1, answerKey: "npc_dota_hero_not_a_hero" }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ points: 0, correct: false, round: expect.any(Object) });
    expect(store.logged).toHaveLength(1);
  });

  it("counts a graded answer in the daily figures", async () => {
    const { earliest: day } = openDailyNumbers();
    const response = await answerDaily(
      post("/api/daily/answer", { day, slot: 0, stage: 1, answerKey: "npc_dota_hero_not_a_hero" }),
    );
    expect(response.status).toBe(200);
    expect(Object.values(store.counts[day] ?? {}).reduce((sum, count) => sum + count, 0)).toBeGreaterThan(0);
  });
});

describe("daily page", () => {
  function sharedSiteUrl() {
    const element = DailyPage();
    const main = element.props.children;
    const arcade = main.props.children;
    expect(arcade.type).toBe(DailyArcade);
    return arcade.props.siteUrl;
  }

  it("links the share text to the public address in ARCADE_APP_URL", () => {
    vi.stubEnv("ARCADE_APP_URL", "https://play.example/");
    expect(sharedSiteUrl()).toBe("https://play.example");
  });

  it("falls back to the production address when ARCADE_APP_URL is unset", () => {
    vi.stubEnv("ARCADE_APP_URL", "");
    expect(sharedSiteUrl()).toBe("https://queuearcade.com");
  });
});
