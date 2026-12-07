import { execFile, execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdir, mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import postgres from "postgres";
import { migrateDatabase } from "../../src/lib/database-schema.mjs";

const HOMEBREW_PG_BIN_DIR = "/opt/homebrew/opt/postgresql@17/bin";
const PG_SETUP_FIX =
  "Run `brew install postgresql@17`, or set PG_BIN_DIR to a PostgreSQL 17 bin directory, " +
  "or set DATABASE_URL / TEST_DATABASE_URL and LAUNCH_DATABASE_TEST_URL to a disposable PostgreSQL 17 database as in .github/workflows/ci.yml.";

function runChild(command, args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, options);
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

function running(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function send(pid, signal) {
  try {
    process.kill(pid, signal);
  } catch {}
}

async function exited(pids, milliseconds) {
  const deadline = Date.now() + milliseconds;
  while (pids.some(running) && Date.now() < deadline) await delay(100);
  return !pids.some(running);
}

function childPids(pid) {
  try {
    return execFileSync("pgrep", ["-P", String(pid)], { encoding: "utf8" })
      .split("\n")
      .filter(Boolean)
      .map(Number);
  } catch {
    return [];
  }
}

async function shutDown(pid, data) {
  for (const [signal, milliseconds] of [
    ["SIGINT", 10_000],
    ["SIGQUIT", 10_000],
  ]) {
    send(pid, signal);
    if (await exited([pid], milliseconds)) return;
  }
  const children = childPids(pid);
  for (const target of [pid, ...children]) send(target, "SIGKILL");
  await exited([pid, ...children], 5_000);
  console.error(
    `PostgreSQL in ${data} ignored fast and immediate shutdown and was killed. ` +
      "Its System V shared memory or semaphores may remain; check ipcs.",
  );
}

function postmasterOf(data) {
  let pid;
  try {
    pid = Number(readFileSync(join(data, "postmaster.pid"), "utf8").split("\n")[0]);
  } catch {
    return null;
  }
  if (!Number.isInteger(pid) || pid <= 0) return null;
  let args = "";
  try {
    args = execFileSync("ps", ["-ww", "-o", "args=", "-p", String(pid)], { encoding: "utf8" });
  } catch {
    return null;
  }
  return ` ${args.trim()} `.includes(` -D ${data} `) ? pid : null;
}

export async function stopDisposablePostgres(directory) {
  const data = join(directory, "data");
  const pid = postmasterOf(data);
  if (pid) await shutDown(pid, data);
  await rm(directory, { recursive: true, force: true });
}

export async function requirePostgres17(binDir = process.env.PG_BIN_DIR || HOMEBREW_PG_BIN_DIR) {
  const version = await promisify(execFile)(join(binDir, "postgres"), ["--version"]).then(
    ({ stdout }) => stdout.trim(),
    () => "no postgres binary",
  );
  if (!/\(PostgreSQL\) 17\./.test(version)) {
    throw new Error(`Disposable PostgreSQL 17 needed in ${binDir}, found ${version}.`);
  }
}

export async function startDisposablePostgres({
  prefix = "queue-arcade-pg-",
  directory: fixedDirectory,
  detached = false,
  binDir = process.env.PG_BIN_DIR || HOMEBREW_PG_BIN_DIR,
  migrate = false,
  signal,
} = {}) {
  const bin = (name) => join(binDir, name);
  await requirePostgres17(binDir).catch((error) => {
    throw new Error(`${error.message} ${PG_SETUP_FIX}`);
  });
  const directory = fixedDirectory ?? (await mkdtemp(join(tmpdir(), prefix)));
  if (fixedDirectory) await mkdir(fixedDirectory);
  const data = join(directory, "data");
  let server = null;
  const stop = async () => {
    if (server && server.exitCode === null && server.signalCode === null) await shutDown(server.pid, data);
    await rm(directory, { recursive: true, force: true });
  };
  try {
    const password = randomBytes(24).toString("hex");
    const passwordFile = join(directory, "password");
    await writeFile(passwordFile, password, { mode: 0o600 });
    const init = await runChild(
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
      { stdio: ["ignore", "ignore", "inherit"], ...(signal ? { signal } : {}) },
    );
    signal?.throwIfAborted();
    if (init.code !== 0) throw new Error(`initdb failed with exit code ${init.code}. ${PG_SETUP_FIX}`);

    const port = await freePort();
    const logPath = join(directory, "server.log");
    const log = await open(logPath, "a");
    server = spawn(
      bin("postgres"),
      ["-D", data, "-h", "127.0.0.1", "-p", String(port), "-k", "", "-c", "fsync=off", "-c", "full_page_writes=off"],
      { stdio: ["ignore", log.fd, log.fd], detached },
    );
    await log.close();
    const deadline = Date.now() + 30_000;
    while (
      (
        await runChild(bin("pg_isready"), ["-h", "127.0.0.1", "-p", String(port)], {
          stdio: "ignore",
          ...(signal ? { signal } : {}),
        })
      ).code !== 0
    ) {
      signal?.throwIfAborted();
      const exited = server.exitCode !== null || server.signalCode !== null;
      if (exited || Date.now() > deadline) {
        const serverLog = await readFile(logPath, "utf8");
        throw new Error(`PostgreSQL 17 ${exited ? "stopped" : "did not start in 30 s"}. Server log:\n${serverLog}`);
      }
      await delay(100);
    }
    const url = `postgres://queue_arcade:${password}@127.0.0.1:${port}/postgres`;
    if (migrate) {
      const sql = postgres(url, { max: 1, connect_timeout: 10, onnotice: () => {} });
      try {
        await migrateDatabase(sql);
      } finally {
        await sql.end({ timeout: 2 });
      }
    }
    if (detached) server.unref();
    return { url, port, binDir, pid: server.pid, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}
