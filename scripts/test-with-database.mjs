#!/usr/bin/env node
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { constants, tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { startDisposablePostgres } from "./lib/disposable-postgres.mjs";

const DATABASE_VARIABLES = ["TEST_DATABASE_URL", "LAUNCH_DATABASE_TEST_URL"];
const stop = new AbortController();
let postgres = null;
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => stop.abort(signal));

function run(command, args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, signal: stop.signal });
    child.once("error", (error) => {
      if (error.name !== "AbortError") reject(error);
    });
    child.once("exit", (code, signal) => resolve({ code, signal }));
  });
}

function testsThatDidNotRun(report) {
  return report.testResults.flatMap((file) =>
    file.assertionResults
      .filter((test) => test.status !== "passed")
      .map((test) => `${relative(process.cwd(), file.name)} > ${test.fullName} (${test.status})`),
  );
}

const vitestArgs = process.argv.slice(2);
const fullRun = vitestArgs.length === 0;
const directory = await mkdtemp(join(tmpdir(), "dota2-trivia-db-gate-"));
try {
  const env = { ...process.env };
  const configured = DATABASE_VARIABLES.filter((name) => env[name]);
  if (configured.length === 1) {
    throw new Error(
      `${configured[0]} is set, but not the other. Set both of ${DATABASE_VARIABLES.join(" and ")}, or neither.`,
    );
  }
  if (configured.length === 0) {
    postgres = await startDisposablePostgres({ prefix: "dota2-trivia-pg-", signal: stop.signal });
    Object.assign(env, {
      TEST_DATABASE_URL: postgres.url,
      LAUNCH_DATABASE_TEST_URL: postgres.url,
      PG_BIN_DIR: postgres.binDir,
    });
    console.log(`Started a disposable PostgreSQL 17 on 127.0.0.1:${postgres.port} for the database tests.`);
  }

  const vitest = join(dirname(createRequire(import.meta.url).resolve("vitest/package.json")), "vitest.mjs");
  const reportPath = join(directory, "vitest.json");
  const args = fullRun ? ["--reporter=default", "--reporter=json", `--outputFile.json=${reportPath}`] : vitestArgs;
  const result = await run(process.execPath, [vitest, "run", ...args], { env, stdio: "inherit" });
  process.exitCode = result.code ?? 1;
  if (fullRun && result.code === 0) {
    const missed = testsThatDidNotRun(JSON.parse(await readFile(reportPath, "utf8")));
    if (missed.length) {
      console.error(`\npnpm test must run every test. These ${missed.length} did not run:\n${missed.join("\n")}`);
      console.error("Remove the skip, or give the test what it needs to run in pnpm test and in CI.");
      process.exitCode = 1;
    }
  }
} catch (error) {
  if (!stop.signal.aborted) {
    console.error(`pnpm test: ${error.message}`);
    process.exitCode = 1;
  }
} finally {
  if (postgres) await postgres.stop();
  await rm(directory, { recursive: true, force: true });
  if (stop.signal.aborted) process.exitCode = 128 + constants.signals[stop.signal.reason];
}
