import { camerasFor } from "@firstchair/adapters/cameras";
import { getResort } from "@firstchair/resorts";

import { fetchCameraFrame, frameResponse } from "@/lib/cameras/proxy";

/** A jpeg camera's current still, same-origin, so the map can use it as a texture. */
export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/resorts/[slug]/cameras/[id]/frame">,
) {
  const { slug, id } = await ctx.params;
  const camera = getResort(slug) ? camerasFor(slug).find((c) => c.id === id) : undefined;
  return frameResponse(await fetchCameraFrame(camera), camera);
}
