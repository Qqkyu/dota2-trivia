import { NextResponse, type NextRequest } from "next/server";
import { preflightRateLimit } from "@/lib/api-protection";
import { getMonthlyTraffic } from "@/lib/alpha-store";
import { logServerError } from "@/lib/server-diagnostics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const limited = preflightRateLimit(request, "traffic", 30);
  if (limited) return limited;
  try {
    return NextResponse.json({ months: await getMonthlyTraffic() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logServerError("traffic.read", error);
    return NextResponse.json({ error: "Traffic figures unavailable." }, { status: 503 });
  }
}
