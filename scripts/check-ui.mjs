#!/usr/bin/env node

import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { randomBytes } from "node:crypto";
import { startDisposablePostgres } from "./lib/disposable-postgres.mjs";
import { assertNativeAudioContainerReady } from "./lib/native-audio-container.mjs";

if (process.platform === "darwin") assertNativeAudioContainerReady();

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
    server.on("error", reject);
  });
}

async function healthy(url) {
  try {
    const response = await fetch(`${url.replace(/\/$/, "")}/api/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(3_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

function run(entry, appUrl, databaseUrl) {
  const [script, locale] = entry.split(" ");
  return new Promise((resolve, reject) => {
    const child = spawn("node", [`scripts/${script}`], {
      stdio: "inherit",
      env: {
        ...process.env,
        APP_URL: appUrl,
        ...(databaseUrl ? { DATABASE_URL: databaseUrl } : {}),
        ...(locale ? { CHECK_LOCALE: locale } : {}),
      },
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${script} failed (${code}).`));
    });
  });
}

const retries = Number(process.env.UI_CHECK_RETRIES ?? 1);
const retried = [];
async function runWithRetry(script, appUrl, databaseUrl) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await run(script, appUrl, databaseUrl);
      if (attempt > 0) retried.push(script);
      return;
    } catch (error) {
      if (attempt >= retries) throw error;
      console.warn(`RETRY ${script} after: ${error.message}`);
    }
  }
}

const preferred = process.env.APP_URL ?? "http://localhost:3000";
let appUrl = preferred;
let server = null;
let postgres = null;
let databaseUrl = process.env.DATABASE_URL?.trim() || "";

if (!(await healthy(appUrl))) {
  if (!databaseUrl) {
    postgres = await startDisposablePostgres({ prefix: "queue-arcade-ui-pg-", migrate: true });
    databaseUrl = postgres.url;
    console.log(`Started a disposable PostgreSQL 17 on 127.0.0.1:${postgres.port} for UI checks.`);
  }
  const port = await freePort();
  appUrl = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, ["scripts/start-production.mjs", "-H", "127.0.0.1", "-p", String(port)], {
    stdio: ["ignore", "ignore", "inherit"],
    env: {
      ...process.env,
      PORT: String(port),
      HOSTNAME: "127.0.0.1",
      DATABASE_URL: databaseUrl,
      ARCADE_APP_URL: appUrl,
      ARCADE_DATA_COUNTRIES: "temporary local verification",
      ARCADE_VOTER_SALT: randomBytes(32).toString("hex"),
      ARCADE_AUTH_SECRET: randomBytes(32).toString("hex"),
      ARCADE_TRUST_PROXY: "none",
      STEAM_WEB_API_KEY: "",
    },
  });
  let startupError = null;
  server.on("error", (error) => {
    startupError = error;
  });
  const startedAt = Date.now();
  while (Date.now() - startedAt < 60_000) {
    if (startupError || server.exitCode !== null) break;
    if (await healthy(appUrl)) break;
    await delay(250);
  }
  if (!(await healthy(appUrl))) {
    server.kill("SIGKILL");
    if (postgres) await postgres.stop();
    throw startupError ?? new Error("Could not start the app for UI checks. Run pnpm dev or pnpm build first.");
  }
}

try {
  for (const script of [
    "check-deploy-handoff.mjs",
    "check-pages.mjs",
    "check-party-lobby.mjs",
    "check-party-previews.mjs",
    "check-party-nicks.mjs",
    "check-party-crowd.mjs",
    "check-public-play.mjs",
    "check-daily.mjs",
    "check-reports-api.mjs",
    "check-party-api.mjs",
    "check-party-ended.mjs",
    "check-round-copy.mjs",
    "check-shop-search.mjs",
    "check-layout.mjs",
    "check-layout.mjs ru",
    "check-russian.mjs",
    "check-hero-search.mjs",
    "check-flashback-ui.mjs",
    "check-ui-recovery.mjs",
    "check-gameplay-recovery.mjs",
    "room-resume-smoke.mjs",
    "check-user-journeys.mjs",
    "check-answer-shortcuts.mjs",
    "check-round-accessibility.mjs",
    "check-shop-accessibility.mjs",
    "check-responsive-ui.mjs",
    "check-native-feedback-sounds.mjs",
    "check-feedback-sounds.mjs",
    "check-rate-limit-live.mjs",
  ]) {
    await runWithRetry(script, appUrl, databaseUrl);
  }
  if (retried.length) console.warn(`Passed on retry: ${retried.join(", ")}`);
} finally {
  if (server && server.exitCode === null) {
    const stopped = new Promise((resolve) => server.once("exit", resolve));
    server.kill("SIGTERM");
    const timeout = setTimeout(() => server.kill("SIGKILL"), 5_000);
    await stopped;
    clearTimeout(timeout);
  }
  if (postgres) await postgres.stop();
}
