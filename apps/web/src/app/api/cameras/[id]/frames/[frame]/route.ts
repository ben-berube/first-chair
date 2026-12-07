import { cameraById, isArchived } from "@firstchair/adapters/cameras";

import { ARCHIVE_RETENTION_MS, framePathname, parseFrameKey } from "@/lib/cameras/archive";
import { FRAME_TIME_HEADER } from "@/lib/cameras/frame-refresher";
import { frameStoreFromEnv } from "@/lib/cameras/frame-store";
import { FRAME_HEADERS } from "@/lib/cameras/frames";

export const dynamic = "force-dynamic";

const DAY_MS = 24 * 60 * 60_000;

const notFound = () =>
  Response.json(
    { error: "no such frame" },
    { status: 404, headers: { "cache-control": "no-store" } },
  );

/** One archived frame, streamed from the private Blob store. Only allowlisted cameras, only inside the retention. */
export async function GET(
  _request: Request,
  ctx: RouteContext<"/api/cameras/[id]/frames/[frame]">,
) {
  const { id, frame } = await ctx.params;
  const camera = cameraById(id);
  const at = frame.endsWith(".jpg") ? parseFrameKey(frame.slice(0, -".jpg".length)) : null;
  if (!camera || !isArchived(camera) || !at) return notFound();
  if (at.getTime() < Date.now() - ARCHIVE_RETENTION_MS - DAY_MS) return notFound();

  const store = frameStoreFromEnv();
  if (!store) {
    return Response.json(
      { error: "the archive's Blob store is not configured" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
  const stored = await store.get(framePathname(camera, at));
  if (!stored) return notFound();
  return new Response(stored.body as BodyInit, {
    headers: { ...FRAME_HEADERS, [FRAME_TIME_HEADER]: at.toISOString() },
  });
}
