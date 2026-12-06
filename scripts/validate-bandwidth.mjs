#!/usr/bin/env node

import { access, readFile, stat } from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import nextConfig from "../next.config.mjs";
import { ROOM_SYNC_HEARTBEAT_MS } from "../src/lib/room-sync.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];

if (ROOM_SYNC_HEARTBEAT_MS !== 5_000) {
  failures.push("The public room returned to a one-second polling cadence.");
}

if (nextConfig.images?.unoptimized !== true) {
  failures.push("Next Image optimization was re-enabled, which would proxy external art and avatars.");
}

const iconPath = join(root, "src", "app", "icon.png");
const icon = await readFile(iconPath);
const iconBytes = (await stat(iconPath)).size;
if (iconBytes > 32_000 || icon.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") {
  failures.push(`The app icon is no longer a compact PNG (found ${iconBytes.toLocaleString()} bytes).`);
}

try {
  await access(join(root, "src", "app", "favicon.ico"), constants.F_OK);
  failures.push("The former 348 KB multi-size favicon returned alongside the compact app icon.");
} catch {}

const headerRules = await nextConfig.headers();
const headerValue = (source, key) =>
  headerRules
    .find((rule) => rule.source === source)
    ?.headers.find((entry) => entry.key.toLowerCase() === key.toLowerCase())?.value;

if (
  headerValue("/icon.png", "Cache-Control") !== "public, max-age=31536000, immutable" ||
  headerValue("/assets/dota2/sounds/:path*", "Cache-Control") !==
    "public, max-age=2592000, stale-while-revalidate=86400"
) {
  failures.push("Stable local app icon or Dota feedback sounds lost their browser-cache policy.");
}

if (failures.length) {
  console.error(failures.map((failure) => `- ${failure}`).join("\n"));
  process.exit(1);
}

console.log(
  `Validated a ${ROOM_SYNC_HEARTBEAT_MS}ms room heartbeat, unoptimized direct images, a ${iconBytes.toLocaleString()} byte app icon, and safe cache headers.`,
);
