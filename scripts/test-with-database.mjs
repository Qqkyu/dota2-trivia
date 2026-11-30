#!/usr/bin/env node
// `pnpm test`: run Vitest with a real PostgreSQL 17, so the database suites run instead of skipping.
// When TEST_DATABASE_URL and LAUNCH_DATABASE_TEST_URL are set (CI, or your own disposable database), use them.
// Otherwise start a throwaway local cluster and delete it after the run, also after a failure or Ctrl-C.
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { constants, tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

const DATABASE_VARIABLES = ["TEST_DATABASE_URL", "LAUNCH_DATABASE_TEST_URL"];
const HOMEBREW_BIN_DIR = "/opt/homebrew/opt/postgresql@17/bin";
const SETUP_FIX =
  "Run `brew install postgresql@17`, or set PG_BIN_DIR to a PostgreSQL 17 bin directory, " +
  "or set TEST_DATABASE_URL and LAUNCH_DATABASE_TEST_URL to a disposable PostgreSQL 17 database as in .github/workflows/ci.yml.";

const stop = new AbortController();
let server;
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

async function freePort() {
  const probe = createServer();
  await new Promise((resolve, reject) => probe.once("error", reject).listen(0, "127.0.0.1", resolve));
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

async function startCluster(binDir, directory) {
  const bin = (name) => join(binDir, name);
  const version = await promisify(execFile)(bin("postgres"), ["--version"]).then(
    ({ stdout }) => stdout.trim(),
    () => "no postgres binary",
  );
  if (!/\(PostgreSQL\) 17\./.test(version)) {
    throw new Error(`The database tests need PostgreSQL 17 in ${binDir}, found ${version}. ${SETUP_FIX}`);
  }
  const password = randomBytes(24).toString("hex");
  const passwordFile = join(directory, "password");
  await writeFile(passwordFile, password, { mode: 0o600 });
  const data = join(directory, "data");
  const init = await run(
    bin("initdb"),
    [
      `--pgdata=${data}`,
      "--auth=scram-sha-256",
      "--username=queue_arcade",
      `--pwfile=${passwordFile}`,
      "--encoding=UTF8",
      "--locale=C",
      "--no-sync",
      "--no-instructions",
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  stop.signal.throwIfAborted();
  if (init.code !== 0) throw new Error(`initdb failed with exit code ${init.code}. ${SETUP_FIX}`);

  const port = await freePort();
  const logPath = join(directory, "server.log");
  const log = await open(logPath, "a");
  // Durability is off because the cluster is deleted after the run.
  server = spawn(
    bin("postgres"),
    ["-D", data, "-h", "127.0.0.1", "-p", String(port), "-k", "", "-c", "fsync=off", "-c", "full_page_writes=off"],
    { stdio: ["ignore", log.fd, log.fd] },
  );
  await log.close();
  const deadline = Date.now() + 30_000;
  while ((await run(bin("pg_isready"), ["-h", "127.0.0.1", "-p", String(port)], { stdio: "ignore" })).code !== 0) {
    stop.signal.throwIfAborted();
    const exited = server.exitCode !== null || server.signalCode !== null;
    if (exited || Date.now() > deadline) {
      const log = await readFile(logPath, "utf8");
      throw new Error(`PostgreSQL 17 ${exited ? "stopped" : "did not start in 30 s"}. Server log:\n${log}`);
    }
    await delay(100);
  }
  const url = `postgres://queue_arcade:${password}@127.0.0.1:${port}/postgres`;
  return { port, env: { TEST_DATABASE_URL: url, LAUNCH_DATABASE_TEST_URL: url, PG_BIN_DIR: binDir } };
}

async function stopServer() {
  if (!server || server.exitCode !== null || server.signalCode !== null) return;
  const exited = new Promise((resolve) => server.once("exit", resolve));
  server.kill("SIGINT");
  const force = setTimeout(() => server.kill("SIGKILL"), 10_000);
  await exited;
  clearTimeout(force);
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
    const cluster = await startCluster(env.PG_BIN_DIR || HOMEBREW_BIN_DIR, directory);
    Object.assign(env, cluster.env);
    console.log(`Started a disposable PostgreSQL 17 on 127.0.0.1:${cluster.port} for the database tests.`);
  }

  const vitest = join(dirname(createRequire(import.meta.url).resolve("vitest/package.json")), "vitest.mjs");
  const reportPath = join(directory, "vitest.json");
  const args = fullRun ? ["--reporter=default", "--reporter=json", `--outputFile.json=${reportPath}`] : vitestArgs;
  const result = await run(process.execPath, [vitest, "run", ...args], { env, stdio: "inherit" });
  process.exitCode = result.code ?? 1;
  // A full run must not skip a test. A skipped database suite is how stale tests passed the local gate before.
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
  await stopServer();
  await rm(directory, { recursive: true, force: true });
  if (stop.signal.aborted) process.exitCode = 128 + constants.signals[stop.signal.reason];
}
