import { cameraById } from "@firstchair/adapters/cameras";
import { getDb, isDatabaseConfigured } from "@firstchair/db";

import { FRAMES_CACHE_CONTROL, parseFramesWindow, readCameraFrames } from "@/lib/cameras/frames";

export const dynamic = "force-dynamic";

/** Archived frames of one camera between `?from` and `?to`, for the viewer's timelapse. */
export async function GET(request: Request, ctx: RouteContext<"/api/cameras/[id]/frames">) {
  const { id } = await ctx.params;
  const camera = cameraById(id);
  if (!camera) {
    return Response.json(
      { error: "unknown camera" },
      { status: 404, headers: { "cache-control": "no-store" } },
    );
  }
  const window = parseFramesWindow(new URL(request.url).searchParams, new Date());
  if ("error" in window) {
    return Response.json(
      { error: window.error },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }
  const body = await readCameraFrames(isDatabaseConfigured() ? getDb() : null, camera, window);
  return Response.json(body, { headers: { "cache-control": FRAMES_CACHE_CONTROL } });
}
