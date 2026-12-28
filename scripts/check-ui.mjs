#!/usr/bin/env node

import { spawn } from "node:child_process";
import { startDisposablePostgres } from "./lib/disposable-postgres.mjs";
import { appIsHealthy, spawnLocalProductionApp, stopLocalProductionApp } from "./lib/local-production-app.mjs";
import { assertNativeAudioContainerReady } from "./lib/native-audio-container.mjs";
import { freePort } from "./lib/free-port.mjs";

if (process.platform === "darwin") assertNativeAudioContainerReady();

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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

const preferred = process.env.APP_URL ?? "http://localhost:3000";
let appUrl = preferred;
let server = null;
let postgres = null;
let databaseUrl = process.env.DATABASE_URL?.trim() || "";

if (!(await appIsHealthy(appUrl))) {
  if (!databaseUrl) {
    postgres = await startDisposablePostgres({ prefix: "queue-arcade-ui-pg-", migrate: true });
    databaseUrl = postgres.url;
    console.log(`Started a disposable PostgreSQL 17 on 127.0.0.1:${postgres.port} for UI checks.`);
  }
  const port = await freePort();
  appUrl = `http://127.0.0.1:${port}`;
  server = spawnLocalProductionApp({ port, databaseUrl, stdio: ["ignore", "ignore", "inherit"] });
  let startupError = null;
  server.on("error", (error) => {
    startupError = error;
  });
  const startedAt = Date.now();
  while (Date.now() - startedAt < 60_000) {
    if (startupError || server.exitCode !== null) break;
    if (await appIsHealthy(appUrl)) break;
    await delay(250);
  }
  if (!(await appIsHealthy(appUrl))) {
    await stopLocalProductionApp(server);
    if (postgres) await postgres.stop();
    throw startupError ?? new Error("Could not start the app for UI checks. Run pnpm dev or pnpm build first.");
  }
}

try {
  for (const script of [
    "visual-smoke.mjs",
    "check-deploy-handoff.mjs",
    "check-pages.mjs",
    "check-party-ui.mjs",
    "check-public-play.mjs",
    "check-daily.mjs",
    "check-reports-api.mjs",
    "check-party-api.mjs",
    "check-round-copy.mjs",
    "check-picker-search.mjs",
    "check-layout.mjs",
    "check-layout.mjs ru",
    "check-russian.mjs",
    "visual-flashback.mjs",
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
    await run(script, appUrl, databaseUrl);
  }
} finally {
  await stopLocalProductionApp(server);
  if (postgres) await postgres.stop();
}
