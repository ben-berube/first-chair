import { getAdapter } from "@firstchair/adapters";
import { getDb, isDatabaseConfigured } from "@firstchair/db";
import { getResort } from "@firstchair/resorts";

import { CONDITIONS_CACHE_CONTROL, getResortConditions } from "@/lib/conditions/read";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, ctx: RouteContext<"/api/resorts/[slug]/conditions">) {
  const { slug } = await ctx.params;
  const resort = getResort(slug);
  if (!resort) {
    return Response.json({ error: `unknown resort: ${slug}` }, { status: 404 });
  }

  try {
    const body = await getResortConditions({
      resort,
      adapter: getAdapter(slug),
      db: isDatabaseConfigured() ? getDb() : null,
      now: new Date(),
    });
    return Response.json(body, { headers: { "cache-control": CONDITIONS_CACHE_CONTROL } });
  } catch (err) {
    console.error(`[conditions] reading ${slug} failed`, err);
    return Response.json(
      { error: "conditions unavailable" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
