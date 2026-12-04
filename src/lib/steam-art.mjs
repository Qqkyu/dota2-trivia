import { STEAM_AVATAR_HOSTS } from "./steam-profile.mjs";

const STEAM_ART_HOSTS = new Set(["cdn.cloudflare.steamstatic.com", "cdn.steamstatic.com"]);
const STEAM_ART_PATH_PREFIX = "/apps/dota2/images/";
const STEAM_ART_QUERIES = new Set(["", "?t=1593393829403"]);
const AVATAR_HOSTS = new Set(STEAM_AVATAR_HOSTS);
const AVATAR_PATH =
  /^\/(?:steamcommunity\/public\/images\/avatars\/[0-9a-f]{2}\/)?[0-9a-f]{40}(?:_medium|_full)?\.jpg$/;
const SEGMENT = /^[A-Za-z0-9._-]+$/;
export const ART_ROUTE = "/api/art";

export function steamArtTarget(host, segments, search = "") {
  if (typeof host !== "string" || !Array.isArray(segments) || segments.length === 0 || segments.length > 12) {
    return null;
  }
  if (!segments.every((segment) => typeof segment === "string" && SEGMENT.test(segment) && !/^\.+$/.test(segment))) {
    return null;
  }
  const path = `/${segments.join("/")}`;
  if (STEAM_ART_HOSTS.has(host)) {
    if (!path.startsWith(STEAM_ART_PATH_PREFIX) || !STEAM_ART_QUERIES.has(search)) return null;
  } else if (AVATAR_HOSTS.has(host)) {
    if (search !== "" || !AVATAR_PATH.test(path)) return null;
  } else {
    return null;
  }
  return `https://${host}${path}${search}`;
}

export function firstPartyArtSrc(src) {
  if (typeof src !== "string" || !src.startsWith("https://")) return src;
  let url;
  try {
    url = new URL(src);
  } catch {
    return src;
  }
  const segments = url.pathname.split("/").filter(Boolean);
  if (!steamArtTarget(url.hostname, segments, url.search)) return src;
  return `${ART_ROUTE}/${url.hostname}/${segments.join("/")}${url.search}`;
}

export function firstPartyArtTree(value) {
  if (typeof value === "string") return firstPartyArtSrc(value);
  if (Array.isArray(value)) return value.map(firstPartyArtTree);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, firstPartyArtTree(entry)]));
  }
  return value;
}
