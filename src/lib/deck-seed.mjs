import { createHmac } from "node:crypto";

let cachedSecret;

export function deckSeedSecret(env = process.env) {
  if (env === process.env && cachedSecret !== undefined) return cachedSecret;
  const secret = env.ARCADE_AUTH_SECRET?.trim();
  if (!secret && env.NODE_ENV === "production") throw new Error("ARCADE_AUTH_SECRET is required in production.");
  const value = secret ? createHmac("sha256", secret).update("queue-arcade:deck-seed:v1").digest("base64url") : "local";
  if (env === process.env) cachedSecret = value;
  return value;
}
