#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const verify = ".agents/skills/verify-queue-arcade/scripts/verify.mjs";
const run = `check-${process.pid}`;
const runDir = `/tmp/dota2-trivia-verify-${run}`;

function step(command) {
  const result = spawnSync(process.execPath, [verify, command, "--run", run], {
    encoding: "utf8",
    env: { ...process.env, VERIFY_RUN: "" },
  });
  return { ok: result.status === 0, output: `${result.stdout}${result.stderr}`.trim() };
}

function groupExists(pgid) {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch {
    return false;
  }
}

const failures = [];
let serverGroup = null;
for (const command of ["launch", "doctor"]) {
  const result = step(command);
  if (!result.ok) {
    const log = `${runDir}/server.log`;
    const tail = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").slice(-15).join("\n") : "";
    failures.push(
      `verify.mjs ${command} failed:\n${result.output}${tail ? `\nLast lines of server.log:\n${tail}` : ""}`,
    );
    break;
  }
}
if (!failures.length) {
  serverGroup = JSON.parse(readFileSync(`${runDir}/state.json`, "utf8")).server.pid;
  process.kill(serverGroup, "SIGKILL");
  const result = step("runs");
  const listed = result.ok ? JSON.parse(result.output).find((entry) => entry.run === run) : null;
  if (!listed?.alive) {
    failures.push(`verify.mjs runs did not report the run alive after its start process died:\n${result.output}`);
  }
}
if (existsSync(`${runDir}/state.json`)) {
  const result = step("cleanup");
  if (!result.ok) failures.push(`verify.mjs cleanup failed:\n${result.output}`);
}
if (serverGroup && groupExists(serverGroup)) {
  process.kill(-serverGroup, "SIGKILL");
  failures.push(`verify.mjs cleanup left processes in the server's process group ${serverGroup}.`);
}
if (failures.length) {
  console.error(failures.join("\n\n"));
  process.exit(1);
}
console.log(`verify-queue-arcade launch, doctor, runs and cleanup passed (run ${run}).`);
