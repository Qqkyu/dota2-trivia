import { afterEach, describe, expect, it, vi } from "vitest";
import { logServerError } from "../src/lib/server-diagnostics.ts";

const secretUrl = "postgres://app:hunter2@db.internal:5432/arcade";
const secretSql = "SELECT steam_id FROM users WHERE session_hash = 'abc'";

function loggedLine(error) {
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  logServerError("test.event", error);
  const line = spy.mock.calls.map((call) => call.join(" ")).join("\n");
  spy.mockRestore();
  return line;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("server error log", () => {
  it.each([
    ["an Error message", Object.assign(new Error(`connect ${secretUrl} failed: ${secretSql}`), { code: "XX000" })],
    ["an unknown error code", { code: secretUrl, message: secretSql }],
    ["a cause", new Error("wrapped", { cause: { code: secretSql, message: secretUrl, query: secretSql } })],
    [
      "a postgres error with query fields",
      Object.assign(new Error(secretSql), { code: "42P01", query: secretSql, detail: secretUrl }),
    ],
    ["a thrown string", `${secretUrl} ${secretSql}`],
  ])("never writes a message, URL or SQL from %s", (_label, error) => {
    const line = loggedLine(error);
    expect(line).not.toContain("hunter2");
    expect(line).not.toContain("db.internal");
    expect(line).not.toContain("SELECT");
    expect(line).not.toContain("session_hash");
  });

  it("keeps a known failure category from the error or its cause", () => {
    expect(loggedLine({ code: "28P01", message: secretSql })).toContain('"errorCode":"28P01"');
    expect(loggedLine(new Error(secretUrl, { cause: { code: "ECONNREFUSED" } }))).toContain(
      '"errorCode":"ECONNREFUSED"',
    );
  });
});
