/**
 * @param {string} pathAndSearch request path with its query string
 * @param {string | null | undefined} hostHeader `x-forwarded-host` or `host`
 * @param {string | undefined} configuredOrigin ARCADE_APP_URL
 * @returns {string | null} absolute URL to redirect to, or null
 */
export function canonicalRedirectUrl(pathAndSearch, hostHeader, configuredOrigin) {
  if (!configuredOrigin || !hostHeader) return null;
  let canonical;
  try {
    canonical = new URL(configuredOrigin);
  } catch {
    return null;
  }
  const host = hostHeader.split(",")[0].trim().toLowerCase().replace(/:\d+$/, "");
  if (!host.endsWith(".onrender.com") || host === canonical.hostname.toLowerCase()) return null;
  const path = typeof pathAndSearch === "string" && pathAndSearch.startsWith("/") ? pathAndSearch : "/";
  return `${canonical.origin}${path}`;
}
