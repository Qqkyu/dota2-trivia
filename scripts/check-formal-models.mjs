#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const TLA_VERSION = "1.7.4";
const TLA_SHA256 = "936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88";
const TLA_URL = `https://github.com/tlaplus/tlaplus/releases/download/v${TLA_VERSION}/tla2tools.jar`;
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const verificationDir = path.join(root, "verification");

function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

async function tlaJar() {
  if (process.env.TLA2TOOLS) return process.env.TLA2TOOLS;
  const jar = path.join(homedir(), ".cache", "tla2tools", TLA_VERSION, "tla2tools.jar");
  if (existsSync(jar) && sha256(jar) === TLA_SHA256) return jar;
  mkdirSync(path.dirname(jar), { recursive: true });
  const response = await fetch(TLA_URL);
  if (!response.ok)
    throw new Error(
      `Download of ${TLA_URL} failed with ${response.status}. Set TLA2TOOLS to a local tla2tools.jar ${TLA_VERSION}.`,
    );
  writeFileSync(jar, Buffer.from(await response.arrayBuffer()));
  if (sha256(jar) !== TLA_SHA256)
    throw new Error(`${jar} does not match the pinned SHA-256 of tla2tools ${TLA_VERSION}.`);
  return jar;
}

function runs(command) {
  return spawnSync(command, ["-version"], { stdio: "ignore" }).status === 0;
}

function java() {
  const candidates = [
    process.env.JAVA,
    process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, "bin", "java"),
    "java",
  ].filter(Boolean);
  const found = candidates.find(runs);
  if (found) return found;
  const mise = spawnSync("mise", ["which", "java", "--tool", "java@temurin-25"], { encoding: "utf8" });
  if (mise.status === 0 && runs(mise.stdout.trim())) return mise.stdout.trim();
  throw new Error("No Java runtime. Run `mise install java@temurin-25`, or set JAVA to a Java 11+ binary.");
}

function cfgIntegers(text) {
  return Object.fromEntries(
    [...text.matchAll(/^\s*(\w+)\s*=\s*(\d+)\s*$/gm)].map(([, name, value]) => [name, Number(value)]),
  );
}

async function sourceDrift(dir, manifest) {
  if (!manifest.source) return [];
  const source = await import(pathToFileURL(path.join(root, manifest.source)).href);
  const problems = [];
  for (const check of manifest.checks.filter((entry) => entry.models === "current")) {
    const values = cfgIntegers(readFileSync(path.join(dir, check.config), "utf8"));
    const tickMs = values[manifest.tickConstant];
    for (const [constant, exportName] of Object.entries(manifest.msConstants ?? {})) {
      const modelMs = values[constant] * tickMs;
      if (modelMs !== source[exportName]) {
        problems.push(
          `${check.config}: ${constant} = ${values[constant]} ticks is ${modelMs} ms, but ${manifest.source} sets ${exportName} = ${source[exportName]}. Update the model and rerun it before you trust a pass.`,
        );
      }
    }
  }
  return problems;
}

async function tlc(javaBin, jar, dir, manifest, config) {
  const work = mkdtempSync(path.join(tmpdir(), "queue-arcade-tlc-"));
  try {
    cpSync(dir, work, { recursive: true });
    if (manifest.generator) {
      const { moduleFor } = await import(pathToFileURL(path.join(dir, manifest.generator)).href);
      const values = cfgIntegers(readFileSync(path.join(dir, config), "utf8"));
      const generated = moduleFor(values);
      const name = generated.match(/MODULE (\w+)/)[1];
      writeFileSync(path.join(work, `${name}.tla`), generated);
    }
    const result = spawnSync(
      javaBin,
      [
        "-XX:+UseParallelGC",
        "-cp",
        jar,
        "tlc2.TLC",
        "-workers",
        "auto",
        "-metadir",
        path.join(work, ".tlc"),
        "-config",
        config,
        manifest.spec,
      ],
      { cwd: work, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
    );
    return `${result.stdout}\n${result.stderr}`;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function outcome(output) {
  if (/Model checking completed\. No error has been found\./.test(output)) return "pass";
  const violated = output.match(/Invariant (\w+) is violated/);
  if (violated) return violated[1];
  return "error";
}

const only = process.argv[2];
const models = readdirSync(verificationDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(path.join(verificationDir, entry.name, "checks.json")))
  .map((entry) => entry.name)
  .filter((name) => !only || name === only);

const javaBin = java();
const jar = await tlaJar();
let failed = 0;

for (const name of models) {
  const dir = path.join(verificationDir, name);
  const manifest = JSON.parse(readFileSync(path.join(dir, "checks.json"), "utf8"));
  for (const problem of await sourceDrift(dir, manifest)) {
    console.error(`FAIL ${name}: ${problem}`);
    failed += 1;
  }
  for (const check of manifest.checks) {
    const started = Date.now();
    const output = await tlc(javaBin, jar, dir, manifest, check.config);
    const got = outcome(output);
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    if (got === check.expect) {
      const verdict = got === "pass" ? "holds" : `fails on ${got}, as the replayed bug must`;
      console.log(`ok   ${name}/${check.config} ${verdict} (${seconds} s)`);
      continue;
    }
    failed += 1;
    console.error(`FAIL ${name}/${check.config}: expected ${check.expect}, got ${got} (${seconds} s)`);
    if (check.expect !== "pass") console.error(`     The model no longer catches the past bug: ${check.story}`);
    console.error(
      output
        .split("\n")
        .filter((line) => line.trim())
        .slice(-60)
        .join("\n"),
    );
  }
}

if (models.length === 0) {
  console.error(only ? `No model named ${only} in verification/.` : "No models in verification/.");
  process.exit(1);
}
if (failed > 0) process.exit(1);
console.log(`${models.length} model(s) checked with TLC ${TLA_VERSION}.`);
