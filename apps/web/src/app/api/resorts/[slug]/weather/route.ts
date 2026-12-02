import { getDb, isDatabaseConfigured } from "@firstchair/db";
import { getResort } from "@firstchair/resorts";

import { getResortWeather, WEATHER_CACHE_CONTROL } from "@/lib/weather/read";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, ctx: RouteContext<"/api/resorts/[slug]/weather">) {
  const { slug } = await ctx.params;
  const resort = getResort(slug);
  if (!resort) {
    return Response.json({ error: `unknown resort: ${slug}` }, { status: 404 });
  }

  try {
    const body = await getResortWeather({
      resort,
      db: isDatabaseConfigured() ? getDb() : null,
      now: new Date(),
    });
    return Response.json(body, { headers: { "cache-control": WEATHER_CACHE_CONTROL } });
  } catch (err) {
    console.error(`[weather] reading ${slug} failed`, err);
    return Response.json(
      { error: "weather unavailable" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
