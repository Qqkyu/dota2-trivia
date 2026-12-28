import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export function spawnLocalProductionApp({
  port,
  databaseUrl,
  appUrl = `http://127.0.0.1:${port}`,
  voterSalt = randomBytes(32).toString("hex"),
  env = {},
  ...options
}) {
  return spawn(process.execPath, ["scripts/start-production.mjs", "-H", "127.0.0.1", "-p", String(port)], {
    ...options,
    cwd: repo,
    env: {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: "1",
      PORT: String(port),
      HOSTNAME: "127.0.0.1",
      DATABASE_URL: databaseUrl,
      ARCADE_APP_URL: appUrl,
      ARCADE_DATA_COUNTRIES: "temporary local verification",
      ARCADE_VOTER_SALT: voterSalt,
      ARCADE_AUTH_SECRET: randomBytes(32).toString("hex"),
      ARCADE_TRUST_PROXY: "none",
      STEAM_WEB_API_KEY: "",
      ...env,
    },
  });
}

export async function appIsHealthy(url) {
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

export async function stopLocalProductionApp(server) {
  if (!server?.pid || server.exitCode !== null || server.signalCode !== null) return;
  const stopped = new Promise((resolve) => server.once("exit", resolve));
  server.kill("SIGTERM");
  const timeout = setTimeout(() => server.kill("SIGKILL"), 5_000);
  await stopped;
  clearTimeout(timeout);
}
