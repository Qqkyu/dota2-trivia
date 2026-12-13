#!/usr/bin/env node

import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  requirePostgres17,
  startDisposablePostgres,
  stopDisposablePostgres,
} from "../../../../scripts/lib/disposable-postgres.mjs";
import { spawnLocalProductionApp } from "../../../../scripts/lib/local-production-app.mjs";

const { chromium } = await import("playwright").catch(() =>
  fail("playwright is not installed. Run pnpm install in the repository root, then try again."),
);

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const DIST_DIR = ".next-verify";
const RUN_PREFIX = "dota2-trivia-verify-";
const RUN_ROOT = "/tmp";
const EVIDENCE_ROOT = path.join(REPO, ".local", "verify");
const CHROME =
  process.env.CHROME_BIN ??
  (process.platform === "darwin"
    ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    : "/usr/bin/google-chrome");
const SIZES = { desktop: [1440, 1000], phone: [390, 844], small: [360, 740], tablet: [820, 1180] };

const HELP = `Usage: verify.mjs <command> [options]

Instance
  launch [--run ID] [--rebuild]   Build ${DIST_DIR} if the source changed, start a new PostgreSQL 17 and the app,
                                  and print the run.
  doctor                          Read-only health check of the run. Exit 1 when it is not worth driving.
  runs                            List runs under ${RUN_ROOT}/${RUN_PREFIX}* and whether they are alive.
  errors                          Print error lines from the run's server log (includes browser error reports).
  env                             Print APP_URL, DATABASE_URL and ARCADE_VOTER_SALT of the run, one per line,
                                  for scripts that need them, for example: env $(verify.mjs env) pnpm -s check:resume
  sql "<SELECT ...>"              Run one query in a read-only transaction on the run's database and print the rows.
  cleanup [--all]                 Stop what this run started and delete its scratch folder. Keeps evidence.

Browser (each --player is its own headless, muted Chrome with its own storage; default p1)
  open <path> [--size desktop|phone|small|tablet|WxH] [--lang en|ru]
                         Navigate. --size and --lang apply only when the player's Chrome starts.
  click <locator>        fill <locator> --value V        press <key> [<locator>]
  back                   The browser's Back button.
  wait <locator> | --phase P | --new-round | --expr JS  [--timeout MS]
                         --new-round waits until another round than the current one is answering.
  state                  URL, title, <main> data attributes, round timer, alerts and status lines.
  aria [<locator>] [--out FILE]        ARIA snapshot (whole page by default).
  shot [--out FILE] [--full]           Screenshot. Default file: <evidence>/<player>-<time>.png
  eval <js expression>   Evaluate in the page and print the JSON result.

Locator: --role R --name N [--exact] | --label L | --text T | --css S, plus [--nth I].
Common: --run ID (or VERIFY_RUN; optional when only one run exists), --player NAME.
Relative --out paths go under the run's evidence folder (${path.relative(REPO, EVIDENCE_ROOT)}/<run>/).`;

const KNOWN_FLAGS = new Set([
  "all",
  "css",
  "exact",
  "expr",
  "full",
  "help",
  "label",
  "lang",
  "name",
  "new-round",
  "nth",
  "out",
  "phase",
  "player",
  "rebuild",
  "role",
  "run",
  "size",
  "text",
  "timeout",
  "value",
]);

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const key = arg.slice(2);
    if (!KNOWN_FLAGS.has(key))
      fail(
        `unknown option ${JSON.stringify(arg)}. Pass each option and its value as separate arguments. See verify.mjs help.`,
      );
    const next = argv[index + 1];
    if (next === undefined || next.startsWith("--")) flags[key] = true;
    else {
      flags[key] = next;
      index += 1;
    }
  }
  return { positional, flags };
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const print = (value) => console.log(typeof value === "string" ? value : JSON.stringify(value, null, 2));
function fail(message) {
  console.error(`verify: ${message}`);
  process.exit(1);
}

function git(...args) {
  return execFileSync("git", args, { cwd: REPO, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
}

function sourceFingerprint() {
  const hash = createHash("sha256");
  hash.update(
    git("ls-tree", "-r", "HEAD")
      .split("\n")
      .filter((line) => !/\t(\.agents|docs)\//.test(line))
      .join("\n"),
  );
  hash.update(git("diff", "HEAD", "--binary", "--", ".", ":(exclude).agents", ":(exclude)docs"));
  for (const file of git("ls-files", "--others", "--exclude-standard", "-z").split("\0").filter(Boolean)) {
    if (file.startsWith(".agents/") || file.startsWith("docs/")) continue;
    hash.update(file);
    hash.update(readFileSync(path.join(REPO, file)));
  }
  return hash.digest("hex").slice(0, 16);
}

function alive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function groupAlive(pgid) {
  if (!Number.isInteger(pgid) || pgid <= 1) return false;
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
    server.on("error", reject);
  });
}

async function fetchJson(url, timeout = 3_000) {
  try {
    const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(timeout) });
    return { status: response.status, body: await response.json().catch(() => null) };
  } catch (error) {
    return { status: 0, error: error.message };
  }
}

function listenerPids(port) {
  if (!port) return [];
  try {
    return execFileSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], { encoding: "utf8" })
      .split("\n")
      .filter(Boolean)
      .map(Number);
  } catch {
    return [];
  }
}

function processGroup(pid) {
  try {
    return Number(execFileSync("ps", ["-o", "pgid=", "-p", String(pid)], { encoding: "utf8" }).trim());
  } catch {
    return null;
  }
}

async function signalGroup(pgid, signal) {
  try {
    process.kill(-pgid, signal);
  } catch {}
  for (let waited = 0; waited < 5_000 && groupAlive(pgid); waited += 100) await delay(100);
}

async function stopGroup(pgid) {
  if (!groupAlive(pgid)) return;
  await signalGroup(pgid, "SIGTERM");
  if (groupAlive(pgid)) await signalGroup(pgid, "SIGKILL");
  if (groupAlive(pgid)) throw new Error(`process group ${pgid} is still running after SIGKILL.`);
}

const runDir = (run) => path.join(RUN_ROOT, `${RUN_PREFIX}${run}`);
const statePath = (run) => path.join(runDir(run), "state.json");
const databaseDir = (run) => path.join(runDir(run), "postgres");

function runDirOverlapsRepo(run) {
  const dir = path.join(realpathSync(RUN_ROOT), `${RUN_PREFIX}${run}`);
  const repo = realpathSync(REPO);
  return dir === repo || repo.startsWith(dir + path.sep) || dir.startsWith(repo + path.sep);
}

const overlapAdvice = (run) =>
  `the run folder ${runDir(run)} is this checkout (${REPO}), and cleanup deletes the run folder. ` +
  `Use another --run, or put the git worktree at a path that does not start with ${RUN_ROOT}/${RUN_PREFIX}.`;

function allRuns() {
  return readdirSync(RUN_ROOT)
    .filter((name) => name.startsWith(RUN_PREFIX) && existsSync(path.join(RUN_ROOT, name, "state.json")))
    .map((name) => name.slice(RUN_PREFIX.length));
}

function selectRun(flags) {
  const run = flags.run ?? process.env.VERIFY_RUN;
  if (run) {
    if (!existsSync(statePath(run))) fail(`no run "${run}". Start one with: verify.mjs launch`);
    return run;
  }
  const runs = allRuns();
  if (runs.length === 1) return runs[0];
  if (runs.length === 0) fail("no run exists. Start one with: verify.mjs launch");
  fail(`several runs exist (${runs.join(", ")}). Pass --run ID or set VERIFY_RUN.`);
}

const readState = (run) => JSON.parse(readFileSync(statePath(run), "utf8"));
function writeState(state) {
  const temporary = `${statePath(state.run)}.${process.pid}`;
  writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  renameSync(temporary, statePath(state.run));
}

async function addPlayer(run, name, player) {
  const lock = `${statePath(run)}.lock`;
  for (let waited = 0; ; waited += 20) {
    try {
      mkdirSync(lock);
      break;
    } catch (error) {
      if (error.code !== "EEXIST" || waited >= 5_000) throw error;
      await delay(20);
    }
  }
  try {
    const current = readState(run);
    current.players[name] = player;
    writeState(current);
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

function builtFingerprint() {
  const file = path.join(REPO, DIST_DIR, "verify-fingerprint");
  return existsSync(path.join(REPO, DIST_DIR, "BUILD_ID")) && existsSync(file)
    ? readFileSync(file, "utf8").trim()
    : null;
}

function liveRunsUsingBuild(except) {
  return allRuns()
    .filter((run) => run !== except)
    .map(readState)
    .filter((state) => groupAlive(state.server?.pid));
}

async function build(run, fingerprint) {
  const others = liveRunsUsingBuild(run);
  if (others.length) {
    fail(
      `the source changed, but run(s) ${others.map((state) => state.run).join(", ")} still serve ${DIST_DIR}. ` +
        "Clean them up first, or verify the other code from its own git worktree.",
    );
  }
  const tsconfigBefore = git("diff", "--", "tsconfig.json");
  const log = path.join(runDir(run), "build.log");
  console.error(`verify: building ${DIST_DIR} (under a minute). Log: ${log}`);
  const out = openSync(log, "w");
  const code = await new Promise((resolve) => {
    const child = spawn("pnpm", ["build"], {
      cwd: REPO,
      stdio: ["ignore", out, out],
      env: { ...process.env, QUEUE_ARCADE_DIST_DIR: DIST_DIR, NEXT_TELEMETRY_DISABLED: "1" },
    });
    child.on("exit", resolve);
  });
  closeSync(out);
  if (code !== 0) fail(`pnpm build failed (exit ${code}). Read ${log}.`);
  if (git("diff", "--", "tsconfig.json") !== tsconfigBefore) {
    fail(`next build edited tsconfig.json. Keep "${DIST_DIR}/types/**/*.ts" in its "include" list and commit it.`);
  }
  writeFileSync(path.join(REPO, DIST_DIR, "verify-fingerprint"), `${fingerprint}\n`);
}

async function launch(flags) {
  const run = typeof flags.run === "string" ? flags.run : new Date().toISOString().replace(/\D/g, "").slice(2, 14);
  if (!/^[\w-]+$/.test(run)) fail("--run may contain only letters, digits, - and _.");
  if (existsSync(statePath(run))) fail(`run "${run}" already exists. Use another --run or clean it up.`);
  if (runDirOverlapsRepo(run)) fail(overlapAdvice(run));
  await requirePostgres17().catch((error) =>
    fail(`${error.message} Run brew install postgresql@17, or set PG_BIN_DIR to a PostgreSQL 17 bin folder.`),
  );
  const dir = runDir(run);
  const evidence = path.join(EVIDENCE_ROOT, run);
  mkdirSync(dir, { recursive: true });
  mkdirSync(evidence, { recursive: true });

  const fingerprint = sourceFingerprint();
  if (flags.rebuild || builtFingerprint() !== fingerprint) await build(run, fingerprint);

  const serverLog = path.join(dir, "server.log");
  const voterSalt = randomBytes(32).toString("hex");
  const state = {
    run,
    url: null,
    port: null,
    fingerprint,
    head: git("rev-parse", "--short", "HEAD").trim(),
    runDir: dir,
    database: null,
    voterSalt,
    serverLog,
    evidenceDir: evidence,
    server: { pid: null },
    players: {},
    startedAt: new Date().toISOString(),
  };
  writeState(state);

  let postgres = null;
  let server = null;
  let problem = `the app did not become ready. Read ${serverLog}, then run: verify.mjs cleanup --run ${run}`;
  try {
    postgres = await startDisposablePostgres({ directory: databaseDir(run), migrate: true, detached: true });
    const port = await freePort();
    const url = `http://127.0.0.1:${port}`;
    const out = openSync(serverLog, "a");
    server = spawnLocalProductionApp({
      port,
      databaseUrl: postgres.url,
      voterSalt,
      env: { QUEUE_ARCADE_DIST_DIR: DIST_DIR },
      detached: true,
      stdio: ["ignore", out, out],
    });
    Object.assign(state, {
      url,
      port,
      server: { pid: server.pid },
      database: { pid: postgres.pid, port: postgres.port, url: postgres.url },
    });
    writeState(state);
    server.unref();
    closeSync(out);

    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline && groupAlive(server.pid)) {
      const left = () => Math.max(1, deadline - Date.now());
      const health = await fetchJson(`${url}/api/health`, Math.min(3_000, left()));
      const play =
        health.body?.status === "ready"
          ? await fetch(`${url}/play`, { signal: AbortSignal.timeout(Math.min(5_000, left())) }).catch(() => null)
          : null;
      if (play?.ok) {
        print({ run, url, evidenceDir: evidence, runDir: dir, next: `verify.mjs doctor --run ${run}` });
        return;
      }
      await delay(500);
    }
  } catch (error) {
    problem = `${error.message.split("\n").slice(0, 6).join("\n")}\nThen run: verify.mjs cleanup --run ${run}`;
  }
  try {
    await stopGroup(server?.pid);
  } finally {
    await postgres?.stop();
  }
  fail(problem);
}

async function doctor(flags) {
  const state = readState(selectRun(flags));
  const checks = {};
  checks.serverProcess = groupAlive(state.server.pid);
  const listeners = listenerPids(state.port);
  checks.portOwnedByRun = listeners.length > 0 && listeners.every((pid) => processGroup(pid) === state.server.pid);
  const health = await fetchJson(`${state.url}/api/health`);
  checks.healthReady = health.body?.status === "ready";
  checks.databaseProcess = alive(state.database?.pid);
  checks.storesOk = ["storage", "accounts", "alpha"].every(
    (key) => health.body?.[key]?.backend === "postgres" && health.body[key].ok === true,
  );
  checks.buildMatchesRun = builtFingerprint() === state.fingerprint;
  checks.buildMatchesSource = sourceFingerprint() === state.fingerprint;
  checks.evidenceDir = existsSync(state.evidenceDir);
  const players = {};
  for (const [name, player] of Object.entries(state.players)) {
    const version = await fetchJson(`http://127.0.0.1:${player.port}/json/version`);
    players[name] = alive(player.pid) && version.status === 200;
  }
  const ok = Object.values(checks).every(Boolean) && Object.values(players).every(Boolean);
  const advice = [];
  if (!checks.buildMatchesSource) advice.push("The code changed since launch. Clean up and launch again to verify it.");
  if (!checks.buildMatchesRun) advice.push(`Another run rebuilt ${DIST_DIR}. Clean up and launch again.`);
  if (!checks.serverProcess || !checks.healthReady) advice.push(`Read ${state.serverLog}.`);
  if (!checks.databaseProcess)
    advice.push(`Read ${path.join(state.runDir, "postgres", "server.log")}, then clean up and launch again.`);
  print({
    ok,
    run: state.run,
    url: state.url,
    head: state.head,
    release: health.body?.release ?? null,
    contentVersion: health.body?.content?.version ?? health.body?.contentVersion ?? null,
    checks,
    players,
    database: state.database?.url ?? null,
    evidenceDir: state.evidenceDir,
    advice,
  });
  if (!ok) process.exitCode = 1;
}

function runs() {
  print(
    allRuns().map((run) => {
      const state = readState(run);
      return {
        run,
        url: state.url,
        alive: groupAlive(state.server?.pid),
        startedAt: state.startedAt,
        evidenceDir: state.evidenceDir,
      };
    }),
  );
}

async function query(positional, flags) {
  const state = readState(selectRun(flags));
  const text = positional.join(" ");
  if (!text) fail('sql needs a query, for example: sql "select count(*) from queue_arcade_round_votes"');
  if (!alive(state.database?.pid)) fail("the run's database is not running. Run: verify.mjs doctor");
  const { default: postgres } = await import("postgres");
  const sql = postgres(state.database.url, { max: 1, connect_timeout: 10, onnotice: () => {} });
  try {
    print(await sql.begin("read only", (transaction) => transaction.unsafe(text, [], { simple: false })));
  } finally {
    await sql.end({ timeout: 2 });
  }
}

function runEnv(flags) {
  const state = readState(selectRun(flags));
  if (!state.voterSalt) fail(`run "${state.run}" was started by an older verify.mjs. Clean it up and launch again.`);
  print(
    [`APP_URL=${state.url}`, `DATABASE_URL=${state.database.url}`, `ARCADE_VOTER_SALT=${state.voterSalt}`].join("\n"),
  );
}

function errors(flags) {
  const state = readState(selectRun(flags));
  const lines = existsSync(state.serverLog) ? readFileSync(state.serverLog, "utf8").split("\n") : [];
  const matches = lines.filter((line) => /error|fail|exception|unhandled/i.test(line));
  print(matches.length ? matches.join("\n") : "No error lines in the server log.");
}

async function cleanup(flags) {
  const targets = flags.all ? allRuns() : [selectRun(flags)];
  for (const run of targets) {
    const state = readState(run);
    for (const player of Object.values(state.players)) await stopGroup(player.pid);
    await stopGroup(state.server?.pid);
    await stopDisposablePostgres(databaseDir(run));
    if (runDirOverlapsRepo(run)) fail(`stopped run "${run}", but kept its folder: ${overlapAdvice(run)}`);
    rmSync(runDir(run), { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    const evidence = existsSync(state.evidenceDir)
      ? readdirSync(state.evidenceDir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
      : [];
    print({ run, stopped: true, evidenceDir: state.evidenceDir, evidenceFiles: evidence.length });
  }
}

function parseSize(value) {
  if (!value || value === true) return SIZES.desktop;
  if (SIZES[value]) return SIZES[value];
  const match = /^(\d+)x(\d+)$/.exec(value);
  if (!match) fail(`--size must be desktop, phone, small, tablet or WxH, not "${value}".`);
  return [Number(match[1]), Number(match[2])];
}

async function startPlayer(state, name, size, lang) {
  const port = await freePort();
  const profile = path.join(state.runDir, `chrome-${name}`);
  const [width, height] = size;
  const chrome = spawn(
    CHROME,
    [
      "--headless=new",
      "--mute-audio",
      "--autoplay-policy=no-user-gesture-required",
      `--lang=${lang}`,
      `--accept-lang=${lang}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-gpu",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      `--window-size=${width},${height}`,
      "about:blank",
    ],
    { detached: true, stdio: "ignore" },
  );
  chrome.unref();
  for (let waited = 0; waited < 15_000; waited += 100) {
    if ((await fetchJson(`http://127.0.0.1:${port}/json/version`, 1_000)).status === 200) {
      state.players[name] = { pid: chrome.pid, port, size: [width, height], lang };
      await addPlayer(state.run, name, state.players[name]);
      return;
    }
    await delay(100);
  }
  await stopGroup(chrome.pid);
  fail(`Chrome for player "${name}" did not open its debug port. Set CHROME_BIN if Chrome is elsewhere.`);
}

async function withPage(state, name, action) {
  const player = state.players[name];
  if (!player || !alive(player.pid)) fail(`player "${name}" has no browser. Run: verify.mjs open / --player ${name}`);
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${player.port}`);
  try {
    const [context] = browser.contexts();
    const page = context.pages().find((entry) => entry.url() !== "about:blank") ?? context.pages()[0];
    return await action(page);
  } finally {
    await browser.close();
  }
}

function locatorFrom(page, flags, positional = []) {
  let locator;
  if (flags.role) {
    locator = page.getByRole(flags.role, {
      ...(typeof flags.name === "string" ? { name: flags.name } : {}),
      exact: Boolean(flags.exact),
    });
  } else if (typeof flags.label === "string") locator = page.getByLabel(flags.label, { exact: Boolean(flags.exact) });
  else if (typeof flags.text === "string") locator = page.getByText(flags.text, { exact: Boolean(flags.exact) });
  else if (typeof flags.css === "string") locator = page.locator(flags.css);
  else if (positional.length) locator = page.locator(positional.join(" "));
  else return null;
  return flags.nth !== undefined ? locator.nth(Number(flags.nth)) : locator;
}

function requireLocator(page, flags, command) {
  const locator = locatorFrom(page, flags);
  if (!locator) fail(`${command} needs a locator: --role R --name N | --label L | --text T | --css S`);
  return locator;
}

function evidencePath(state, out, fallbackName) {
  const file = typeof out === "string" ? out : fallbackName;
  const resolved = path.isAbsolute(file) ? file : path.join(state.evidenceDir, file);
  mkdirSync(path.dirname(resolved), { recursive: true });
  return resolved;
}

const PAGE_STATE = () => {
  const main = document.querySelector("main");
  const visible = (element) => element.getClientRects().length > 0;
  const texts = (selector) =>
    [...document.querySelectorAll(selector)]
      .filter(visible)
      .map((element) => element.textContent.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .slice(0, 8);
  return {
    url: location.href,
    title: document.title,
    main: main ? { ...main.dataset } : null,
    timer: document.querySelector('[data-testid="round-timer"]')?.textContent ?? null,
    headings: texts("h1, h2"),
    alerts: texts('[role="alert"], [role="status"], [aria-live="assertive"], [aria-live="polite"]'),
    focused: (() => {
      const element = document.activeElement;
      if (!element || element === document.body) return null;
      const name = element.getAttribute("aria-label") || element.textContent || element.getAttribute("name") || "";
      return `${element.tagName.toLowerCase()} ${name.replace(/\s+/g, " ").trim().slice(0, 80)}`.trim();
    })(),
  };
};

async function browserCommand(command, positional, flags) {
  const state = readState(selectRun(flags));
  const name = typeof flags.player === "string" ? flags.player : "p1";
  const timeout = Number(flags.timeout ?? 15_000);

  if (command === "open") {
    const target = positional[0] ?? "/";
    if (!state.players[name] || !alive(state.players[name].pid)) {
      const lang = typeof flags.lang === "string" ? flags.lang : "en";
      if (!["en", "ru"].includes(lang)) fail('--lang must be "en" or "ru".');
      await startPlayer(state, name, parseSize(flags.size), lang);
    }
    return withPage(state, name, async (page) => {
      await page.goto(new URL(target, state.url).href, { waitUntil: "load", timeout: Math.max(timeout, 30_000) });
      await page
        .waitForFunction(() => document.querySelector("main")?.dataset.clientReady !== "false", null, { timeout })
        .catch(() => undefined);
      print(await page.evaluate(PAGE_STATE));
    });
  }

  return withPage(state, name, async (page) => {
    switch (command) {
      case "click": {
        await requireLocator(page, flags, command).click({ timeout });
        break;
      }
      case "fill": {
        if (typeof flags.value !== "string") fail("fill needs --value V.");
        await requireLocator(page, flags, command).fill(flags.value, { timeout });
        break;
      }
      case "press": {
        const key = positional[0];
        if (!key) fail("press needs a key, for example: press Enter");
        const locator = locatorFrom(page, flags);
        if (locator) await locator.press(key, { timeout });
        else await page.keyboard.press(key);
        break;
      }
      case "wait": {
        if (flags["new-round"]) {
          const current = await page.evaluate(() => document.querySelector("main")?.dataset.roundId ?? "");
          await page.waitForFunction(
            (previous) => {
              const main = document.querySelector("main");
              return main?.dataset.phase === "answering" && main.dataset.roundId && main.dataset.roundId !== previous;
            },
            current,
            { timeout },
          );
        } else if (typeof flags.phase === "string") {
          await page.waitForFunction((phase) => document.querySelector("main")?.dataset.phase === phase, flags.phase, {
            timeout,
          });
        } else if (typeof flags.expr === "string") {
          const deadline = Date.now() + timeout;
          let last;
          for (;;) {
            let value = false;
            try {
              value = await page.evaluate(flags.expr);
              last = value;
            } catch (error) {
              last = String(error.message ?? error).split("\n")[0];
            }
            if (value) break;
            if (Date.now() >= deadline)
              fail(`wait --expr timed out after ${timeout} ms. Last value: ${JSON.stringify(last)}`);
            await delay(250);
          }
        } else {
          await requireLocator(page, flags, command).first().waitFor({ state: "visible", timeout });
        }
        break;
      }
      case "state":
        break;
      case "aria": {
        const locator = locatorFrom(page, flags) ?? page.locator("body");
        const snapshot = await locator.first().ariaSnapshot({ timeout });
        if (flags.out) {
          const file = evidencePath(state, flags.out, "");
          writeFileSync(file, `${snapshot}\n`);
          print({ saved: file });
        } else print(snapshot);
        return;
      }
      case "shot": {
        const file = evidencePath(state, flags.out, `${name}-${Date.now()}.png`);
        await page.screenshot({ path: file, fullPage: Boolean(flags.full) });
        print({ saved: file });
        return;
      }
      case "back": {
        const session = await page.context().newCDPSession(page);
        const { currentIndex, entries } = await session.send("Page.getNavigationHistory");
        await session.detach();
        const previous = entries[currentIndex - 1];
        if (!previous || previous.url === "about:blank")
          fail("back has no earlier page in this player's Chrome, so it stays put. open a page first.");
        await page.goBack({ waitUntil: "load", timeout: Math.max(timeout, 30_000) });
        await page
          .waitForFunction(() => document.querySelector("main")?.dataset.clientReady !== "false", null, { timeout })
          .catch(() => undefined);
        break;
      }
      case "eval": {
        const expression = positional.join(" ");
        if (!expression) fail("eval needs a JavaScript expression.");
        print(await page.evaluate(expression));
        return;
      }
      default:
        fail(`unknown command "${command}". Run: verify.mjs help`);
    }
    if (["click", "fill", "press"].includes(command)) {
      await page.waitForTimeout(300);
      await page.waitForLoadState("load", { timeout }).catch(() => undefined);
    }
    print(await page.evaluate(PAGE_STATE));
  });
}

const [command = "help", ...rest] = process.argv.slice(2);
const { positional, flags } = parseArgs(rest);
try {
  if (command === "help" || flags.help) print(HELP);
  else if (command === "launch") await launch(flags);
  else if (command === "doctor") await doctor(flags);
  else if (command === "runs") runs();
  else if (command === "errors") errors(flags);
  else if (command === "env") runEnv(flags);
  else if (command === "sql") await query(positional, flags);
  else if (command === "cleanup") await cleanup(flags);
  else await browserCommand(command, positional, flags);
} catch (error) {
  fail(error.message.split("\n").slice(0, 6).join("\n"));
}
