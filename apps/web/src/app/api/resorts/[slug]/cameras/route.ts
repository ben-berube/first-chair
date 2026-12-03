import { getResort } from "@firstchair/resorts";

import { CAMERAS_CACHE_CONTROL, getResortCameras } from "@/lib/cameras/read";

export async function GET(_request: Request, ctx: RouteContext<"/api/resorts/[slug]/cameras">) {
  const { slug } = await ctx.params;
  const resort = getResort(slug);
  if (!resort) {
    return Response.json({ error: `unknown resort: ${slug}` }, { status: 404 });
  }
  return Response.json(getResortCameras(resort), {
    headers: { "cache-control": CAMERAS_CACHE_CONTROL },
  });
}
