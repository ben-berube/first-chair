import { getAdapter } from "@firstchair/adapters";
import { getDb, isDatabaseConfigured } from "@firstchair/db";
import { getResort } from "@firstchair/resorts";

import { getResortStatus, STATUS_CACHE_CONTROL } from "@/lib/status/read";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, ctx: RouteContext<"/api/resorts/[slug]/status">) {
  const { slug } = await ctx.params;
  const resort = getResort(slug);
  if (!resort) {
    return Response.json({ error: `unknown resort: ${slug}` }, { status: 404 });
  }

  try {
    const body = await getResortStatus({
      resort,
      adapter: getAdapter(slug),
      db: isDatabaseConfigured() ? getDb() : null,
      now: new Date(),
    });
    return Response.json(body, { headers: { "cache-control": STATUS_CACHE_CONTROL } });
  } catch (err) {
    console.error(`[status] reading ${slug} failed`, err);
    return Response.json(
      { error: "status unavailable" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
