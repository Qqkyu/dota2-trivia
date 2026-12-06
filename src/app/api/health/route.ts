import { NextResponse } from "next/server";
import { getAccountStoreHealth } from "@/lib/account-store";
import { getAlphaStoreHealth } from "@/lib/alpha-store";
import { configuredApplicationOrigin, configuredAuthSecret, configuredDataCountries } from "@/lib/auth-session";
import { DEFAULT_GAME_ID, GAME_CATALOGS } from "@/lib/game-catalogs";
import { configuredReviewerSteamIds, invalidReviewerSteamIds } from "@/lib/question-review";
import { logServerError } from "@/lib/server-diagnostics";
import { getVoteStoreHealth } from "@/lib/vote-store";
import { getStoreMaintenanceStatus } from "@/lib/store-maintenance";
import { preflightRateLimit } from "@/lib/api-protection";
import { handoffReadiness, instanceId, releaseId } from "@/lib/deploy-handoff.mjs";
import { privateRoomStats } from "@/lib/private-rooms.mjs";
import { publicRoundClock } from "@/lib/public-rooms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const limited = preflightRateLimit(request, "health", 120);
  if (limited) return limited;
  const catalog = GAME_CATALOGS[DEFAULT_GAME_ID];
  try {
    if (process.env.NODE_ENV === "production" && !process.env.ARCADE_VOTER_SALT?.trim()) {
      throw new Error("ARCADE_VOTER_SALT is required in production.");
    }
    configuredAuthSecret();
    configuredApplicationOrigin(request);
    configuredDataCountries();
    if (invalidReviewerSteamIds().length) throw new Error("ARCADE_REVIEWER_STEAM_IDS contains an invalid SteamID.");
    if (!process.env.DATABASE_URL?.trim()) {
      throw new Error("DATABASE_URL is required for PostgreSQL storage.");
    }
    const [storage, accounts, alpha] = await Promise.all([
      getVoteStoreHealth(),
      getAccountStoreHealth(),
      getAlphaStoreHealth(),
    ]);
    const now = Date.now();
    const handoff = await handoffReadiness({
      origin: configuredApplicationOrigin(request),
      clock: publicRoundClock(now),
      now,
    });
    if (!handoff.ready) {
      return NextResponse.json(
        { status: "warming", wait: handoff.reason, release: releaseId(), instance: instanceId() },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      {
        status: "ready",
        release: releaseId(),
        instance: instanceId(),
        parties: privateRoomStats(now),
        storage,
        accounts,
        alpha,
        maintenance: getStoreMaintenanceStatus(),
        steam: { profileEnrichment: Boolean(process.env.STEAM_WEB_API_KEY?.trim()) },
        reviews: { reviewersConfigured: configuredReviewerSteamIds().length },
        content: {
          gameId: catalog.id,
          version: catalog.contentVersion,
          questions: catalog.questions.length,
        },
        serverNow: Date.now(),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    logServerError("health.readiness", error);
    return NextResponse.json(
      { status: "unavailable", storage: { backend: "postgres", ok: false } },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
