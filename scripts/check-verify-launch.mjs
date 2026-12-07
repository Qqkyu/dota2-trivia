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

let failure = null;
for (const command of ["launch", "doctor"]) {
  const result = step(command);
  if (!result.ok) {
    const log = `${runDir}/server.log`;
    const tail = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").slice(-15).join("\n") : "";
    failure = `verify.mjs ${command} failed:\n${result.output}${tail ? `\nLast lines of server.log:\n${tail}` : ""}`;
    break;
  }
}
if (existsSync(`${runDir}/state.json`)) {
  const result = step("cleanup");
  if (!result.ok) failure ??= `verify.mjs cleanup failed:\n${result.output}`;
}
if (failure) {
  console.error(failure);
  process.exit(1);
}
console.log(`verify-queue-arcade launch, doctor and cleanup passed (run ${run}).`);
