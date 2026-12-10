import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assertProductionConfig, validateProductionConfig } from "../src/lib/production-config.mjs";
import { diagnosticErrorCode } from "../src/lib/diagnostic-error-code.mjs";
import { requestClientAddress } from "../src/lib/rate-limit.mjs";

const valid = {
  NODE_ENV: "production",
  DATABASE_URL: "postgres://app:private-password@localhost/arcade",
  ARCADE_APP_URL: "https://arcade.example",
  ARCADE_AUTH_SECRET: "a".repeat(32),
  ARCADE_VOTER_SALT: "b".repeat(32),
  ARCADE_DATA_COUNTRIES: "Germany",
  ARCADE_TRUST_PROXY: "x-real-ip",
};

describe("production configuration boundary", () => {
  it("accepts separate secrets, a canonical origin and Postgres", () => {
    expect(validateProductionConfig(valid)).toEqual([]);
    expect(() => assertProductionConfig(valid)).not.toThrow();
  });
  it("accepts explicit Cloudflare header trust without enabling it from Render metadata", () => {
    expect(validateProductionConfig({ ...valid, ARCADE_TRUST_PROXY: "cf-connecting-ip" })).toEqual([]);
    expect(validateProductionConfig({ ...valid, ARCADE_TRUST_PROXY: undefined, RENDER: "true" })).toContainEqual({
      variable: "ARCADE_TRUST_PROXY",
      code: "CONFIG_PROXY_REQUIRED",
    });
  });
  it("fails before listening without exposing secret values", () => {
    const env = { ...valid, ARCADE_AUTH_SECRET: "private-short-secret", DATABASE_URL: "private-bad-connection" };
    const failures = validateProductionConfig(env);
    expect(failures.map((entry) => entry.code)).toContain("CONFIG_AUTH_SECRET_SHORT");
    expect(failures.map((entry) => entry.code)).toContain("CONFIG_DATABASE_INVALID");
    expect(JSON.stringify(failures)).not.toContain("private-");
    expect(() => assertProductionConfig(env)).toThrow("ARCADE_AUTH_SECRET configuration is invalid");
  });
  it.each([
    ["ARCADE_AUTH_SECRET", "leak-auth-value"],
    ["ARCADE_VOTER_SALT", "leak-salt-value"],
    ["ARCADE_APP_URL", "ftp://leak-origin.example"],
    ["DATABASE_URL", "mysql://leak-user:leak-password@leak-host/db"],
    ["DATABASE_POOL_SIZE", "leak-pool"],
    ["ARCADE_TRUST_PROXY", "leak-proxy"],
    ["ARCADE_AUTO_MIGRATE", "leak-migrate"],
    ["ARCADE_ROUND_RETENTION_HOURS", "leak-retention"],
    ["ARCADE_REVIEWER_STEAM_IDS", "leak-reviewer"],
  ])("reports an invalid %s by name and code only, never its value", (variable, bad) => {
    const env = { ...valid, [variable]: bad };
    const failures = validateProductionConfig(env);
    expect(failures.map((entry) => entry.variable)).toContain(variable);
    for (const entry of failures) expect(Object.keys(entry).sort()).toEqual(["code", "variable"]);
    expect(JSON.stringify(failures)).not.toContain("leak");
    let thrown;
    try {
      assertProductionConfig(env);
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(Error);
    const exposed = [String(thrown), thrown.stack, JSON.stringify(thrown), JSON.stringify(thrown.cause ?? null)];
    for (const text of exposed) expect(text).not.toContain("leak");
  });
  it("rejects cross-purpose secrets, insecure or noncanonical origins and unknown proxy modes", () => {
    expect(validateProductionConfig({ ...valid, ARCADE_VOTER_SALT: valid.ARCADE_AUTH_SECRET })).toContainEqual({
      variable: "ARCADE_AUTH_SECRET",
      code: "CONFIG_SECRETS_EQUAL",
    });
    for (const origin of ["http://arcade.example", "https://arcade.example/path", "https://user:pass@arcade.example"]) {
      expect(validateProductionConfig({ ...valid, ARCADE_APP_URL: origin })).toContainEqual({
        variable: "ARCADE_APP_URL",
        code: "CONFIG_ORIGIN_INVALID",
      });
    }
    expect(validateProductionConfig({ ...valid, ARCADE_TRUST_PROXY: "all" })).toContainEqual({
      variable: "ARCADE_TRUST_PROXY",
      code: "CONFIG_PROXY_INVALID",
    });
  });
  it("requires an explicit public policy and permits conservative shared limits before ingress verification", () => {
    for (const mode of [undefined, ""]) {
      expect(validateProductionConfig({ ...valid, ARCADE_TRUST_PROXY: mode })).toContainEqual({
        variable: "ARCADE_TRUST_PROXY",
        code: "CONFIG_PROXY_REQUIRED",
      });
      expect(
        validateProductionConfig({ ...valid, ARCADE_APP_URL: "http://127.0.0.1:3210", ARCADE_TRUST_PROXY: mode }),
      ).toEqual([]);
    }
    expect(validateProductionConfig({ ...valid, ARCADE_TRUST_PROXY: "none" })).toEqual([]);
    expect(() => assertProductionConfig({ ...valid, ARCADE_TRUST_PROXY: "none" })).not.toThrow();
    const request = new Request(valid.ARCADE_APP_URL, {
      headers: {
        "cf-connecting-ip": "192.0.2.50",
        "x-real-ip": "192.0.2.51",
        "x-forwarded-for": "192.0.2.52",
      },
    });
    expect(requestClientAddress(request, "none")).toBe("unknown");
  });
  it("requires PostgreSQL in production and permits builds without deployment secrets", () => {
    expect(validateProductionConfig({ ...valid, DATABASE_URL: "" })).toContainEqual({
      variable: "DATABASE_URL",
      code: "CONFIG_DATABASE_MISSING",
    });
    expect(() =>
      assertProductionConfig({ NODE_ENV: "production", NEXT_PHASE: "phase-production-build" }),
    ).not.toThrow();
    expect(() => assertProductionConfig({ NODE_ENV: "development" })).not.toThrow();
  });
});

it("logs known operational categories but never arbitrary error codes or messages", () => {
  expect(diagnosticErrorCode({ code: "28P01", message: "password=secret" })).toBe("28P01");
  expect(diagnosticErrorCode({ cause: { code: "ECONNREFUSED" } })).toBe("ECONNREFUSED");
  expect(diagnosticErrorCode({ code: "secret-token-value" })).toBeUndefined();
});

function walkFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (/\.(?:[cm]?[jt]sx?)$/.test(entry.name)) out.push(full);
  }
  return out;
}

it("documents only environment variables that the app, scripts, or Dockerfile read", () => {
  const root = process.cwd();
  const envExampleVars = readFileSync(path.join(root, ".env.example"), "utf8")
    .split(/\r?\n/)
    .map((line) => line.match(/^([A-Z][A-Z0-9_]*)=/)?.[1])
    .filter(Boolean);
  const renderVars = readFileSync(path.join(root, "render.yaml"), "utf8")
    .split(/\r?\n/)
    .map((line) => line.match(/^\s*-\s*key:\s*([A-Z][A-Z0-9_]*)\s*$/)?.[1])
    .filter(Boolean);
  const sources = [
    ...walkFiles(path.join(root, "src")),
    ...walkFiles(path.join(root, "scripts")),
    path.join(root, "Dockerfile"),
    path.join(root, "next.config.mjs"),
  ].map((file) => readFileSync(file, "utf8"));
  const declared = [...new Set([...envExampleVars, ...renderVars])];
  const unused = declared.filter((name) => !sources.some((text) => text.includes(name)));
  expect(unused).toEqual([]);
});

it("copies only build-context paths that exist into the container image", () => {
  const root = process.cwd();
  const missing = readFileSync(path.join(root, "Dockerfile"), "utf8")
    .split(/\r?\n/)
    .filter((line) => /^COPY\s/.test(line) && !/\s--from=/.test(line))
    .flatMap((line) =>
      line
        .split(/\s+/)
        .slice(1)
        .filter((word) => !word.startsWith("--"))
        .slice(0, -1),
    )
    .filter((source) => !existsSync(path.join(root, source)));
  expect(missing).toEqual([]);
});
