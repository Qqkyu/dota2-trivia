import type { MetadataRoute } from "next";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const origin = new URL(process.env.ARCADE_APP_URL?.trim() || "http://localhost:3000").origin;
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/ops"] }],
    sitemap: `${origin}/sitemap.xml`,
    host: origin,
  };
}
