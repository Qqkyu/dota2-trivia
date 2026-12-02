import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { cachedSteamArt } = vi.hoisted(() => ({
  cachedSteamArt: vi.fn(async () => ({ bytes: new Uint8Array([137, 80, 78, 71]).buffer, contentType: "image/png" })),
}));
vi.mock("../src/lib/steam-art-cache.mjs", () => ({ cachedSteamArt }));
const { GET } = await import("../src/app/api/art/[...path]/route.ts");

const HERO_GRID_ICONS = 127;
const ART = ["cdn.cloudflare.steamstatic.com", "apps", "dota2", "images", "dota_react", "heroes", "icons"];
let address = 0;

function artRequest(ip, segments, search = "") {
  const url = `http://localhost/api/art/${segments.join("/")}${search}`;
  return GET(new NextRequest(url, { headers: { "x-real-ip": ip } }), {
    params: Promise.resolve({ path: segments }),
  });
}

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("ARCADE_TRUST_PROXY", "x-real-ip");
  vi.stubEnv("ARCADE_VOTER_SALT", "art-route-test-voter-salt-at-least-32-characters");
  cachedSteamArt.mockClear();
  address += 1;
});
afterEach(() => vi.unstubAllEnvs());

it("serves Valve art from this site with a long cache life", async () => {
  const response = await artRequest(`192.0.2.${address}`, [...ART, "axe.png"]);
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toBe("image/png");
  expect(response.headers.get("cache-control")).toContain("public");
  expect(cachedSteamArt).toHaveBeenCalledWith(
    "https://cdn.cloudflare.steamstatic.com/apps/dota2/images/dota_react/heroes/icons/axe.png",
  );
});

it("fetches nothing outside the allowed art paths", async () => {
  const ip = `192.0.2.${address}`;
  expect((await artRequest(ip, ["evil.example", "apps", "dota2", "images", "x.png"])).status).toBe(404);
  expect((await artRequest(ip, ["cdn.steamstatic.com", "apps", "570", "header.jpg"])).status).toBe(404);
  expect((await artRequest(ip, [...ART, "axe.png"], "?a=1")).status).toBe(404);
  expect(cachedSteamArt).not.toHaveBeenCalled();
});

it("lets a 40-player party behind one address each load the full hero grid", async () => {
  const ip = `198.51.100.${address}`;
  const statuses = new Map();
  for (let player = 0; player < 40; player += 1) {
    for (let icon = 0; icon < HERO_GRID_ICONS; icon += 1) {
      const { status } = await artRequest(ip, [...ART, `hero${icon}.png`]);
      statuses.set(status, (statuses.get(status) ?? 0) + 1);
    }
  }
  expect(Object.fromEntries(statuses)).toEqual({ 200: 40 * HERO_GRID_ICONS });
}, 60_000);

it("still limits one address that floods the art route", async () => {
  const ip = `203.0.113.${address}`;
  let limited = null;
  for (let index = 0; index < 20_000 && !limited; index += 1) {
    const response = await artRequest(ip, [...ART, "axe.png"]);
    if (response.status === 429) limited = response;
  }
  expect(limited?.headers.get("retry-after")).toMatch(/^\d+$/);
}, 60_000);
