import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { ACCOUNT_SESSION_COOKIE, sessionTokenHash } from "../src/lib/steam-auth.mjs";

const { deleteSession, loggedError } = vi.hoisted(() => ({ deleteSession: vi.fn(), loggedError: vi.fn() }));
vi.mock("../src/lib/account-store", () => ({
  getUserBySession: vi.fn(),
  createAccountSession: vi.fn(),
  deleteAccountSession: deleteSession,
}));
vi.mock("../src/lib/server-diagnostics", () => ({ logServerError: loggedError }));

import { POST as logout } from "../src/app/api/auth/logout/route.ts";

const origin = "https://arcade.example";
const token = "a".repeat(43);

function logoutRequest() {
  return new NextRequest(`${origin}/api/auth/logout`, {
    method: "POST",
    headers: { origin, cookie: `${ACCOUNT_SESSION_COOKIE}=${token}` },
  });
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("ARCADE_APP_URL", origin);
  deleteSession.mockReset().mockResolvedValue(undefined);
  loggedError.mockReset();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("sign out", () => {
  it("revokes the stored session, then clears the cookie", async () => {
    const response = await logout(logoutRequest());
    expect(deleteSession).toHaveBeenCalledWith(sessionTokenHash(token));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${origin}/`);
    expect(response.cookies.get(ACCOUNT_SESSION_COOKIE)).toMatchObject({ value: "", maxAge: 0 });
  });

  it("keeps the cookie and reports failure when the session cannot be revoked", async () => {
    deleteSession.mockRejectedValue(new Error("database offline"));
    const response = await logout(logoutRequest());
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe(`${origin}/profile?signOut=failed`);
    expect(response.cookies.get(ACCOUNT_SESSION_COOKIE)).toBeUndefined();
    expect(response.headers.getSetCookie().join("\n")).not.toContain(ACCOUNT_SESSION_COOKIE);
    expect(loggedError).toHaveBeenCalledOnce();
  });
});
