#!/usr/bin/env node

import { randomUUID } from "node:crypto";
import { access } from "node:fs/promises";
import path from "node:path";
import { startDisposablePostgres } from "./lib/disposable-postgres.mjs";
import { appIsHealthy, spawnLocalProductionApp, stopLocalProductionApp } from "./lib/local-production-app.mjs";
import { freePort } from "./lib/free-port.mjs";

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const distDir = process.env.QUEUE_ARCADE_DIST_DIR || ".next";
try {
  await access(path.join(process.cwd(), distDir, "BUILD_ID"));
} catch {
  throw new Error(`Need a production build in ${distDir} for the rate-limit check. Run pnpm build.`);
}

const port = await freePort();
const appUrl = `http://127.0.0.1:${port}`;
let postgres = null;
let databaseUrl = process.env.DATABASE_URL?.trim() || "";
if (!databaseUrl) {
  postgres = await startDisposablePostgres({ prefix: "queue-arcade-limits-pg-", migrate: true });
  databaseUrl = postgres.url;
}
const logs = [];
const server = spawnLocalProductionApp({ port, databaseUrl, stdio: ["ignore", "pipe", "pipe"] });
let startupError = null;
server.on("error", (error) => {
  startupError = error;
});
for (const stream of [server.stdout, server.stderr]) {
  stream?.on("data", (chunk) => {
    logs.push(String(chunk));
    if (logs.length > 40) logs.shift();
  });
}

try {
  const startedAt = Date.now();
  while (Date.now() - startedAt < 60_000) {
    if (startupError) throw startupError;
    if (server.exitCode != null) {
      throw new Error(`Production server exited (${server.exitCode}).\n${logs.join("")}`);
    }
    if (await appIsHealthy(appUrl)) break;
    await delay(250);
  }
  if (!(await appIsHealthy(appUrl))) {
    throw new Error(`Production server did not start for the rate-limit check.\n${logs.join("")}`);
  }

  const playerId = `rate-limit-${randomUUID()}`;
  const round = await fetch(
    `${appUrl}/api/rounds?gameId=dota2&mode=mixed&filter=Mixed&playerId=${encodeURIComponent(playerId)}`,
    { cache: "no-store" },
  );
  const payload = await round.json();
  const roundId = payload.round?.id;
  if (!round.ok || !roundId) throw new Error("Could not read a public round for the rate-limit check.");

  const statuses = [];
  let retryAfter = null;
  for (let attempt = 0; attempt < 13; attempt += 1) {
    const response = await fetch(`${appUrl}/api/votes`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: new URL(appUrl).origin },
      body: JSON.stringify({
        gameId: "dota2",
        mode: "mixed",
        filter: "Mixed",
        roundId,
        answerIndex: 0,
        voterId: playerId,
      }),
    });
    statuses.push(response.status);
    if (response.status === 429) retryAfter = response.headers.get("retry-after");
  }
  if (statuses[12] !== 429) {
    throw new Error(`Vote rate limit did not fire (statuses ${statuses.join(",")}).`);
  }
  if (!retryAfter) {
    throw new Error("429 had no Retry-After header.");
  }
  console.log("Validated production vote rate limit (12 then 429).");
} finally {
  await stopLocalProductionApp(server);
  if (postgres) await postgres.stop();
}
