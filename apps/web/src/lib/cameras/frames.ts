import { isArchived, type ArchivedCamera } from "@firstchair/adapters/cameras";
import type { Camera } from "@firstchair/adapters";
import { camSnapshotsBetween, type Database } from "@firstchair/db";

import {
  ARCHIVE_RETENTION_DAYS,
  ARCHIVE_RETENTION_MS,
  archivedFrameUrl,
  type CameraFramesResponse,
} from "./archive";

const DAY_MS = 24 * 60 * 60_000;

/** The frame list changes every 10 minutes at most; the edge holds it for one. */
export const FRAMES_CACHE_CONTROL = "public, max-age=60, s-maxage=60, stale-while-revalidate=300";
/** A frame never changes once archived. */
export const FRAME_CACHE_CONTROL = "public, max-age=86400, s-maxage=86400, immutable";

/**
 * Headers on every archived frame: other sites can't embed it (`Cross-Origin-Resource-Policy`), search engines don't
 * index it, and there are no CORS headers, so the archive is only ever shown inside this app.
 */
export const FRAME_HEADERS = {
  "content-type": "image/jpeg",
  "cache-control": FRAME_CACHE_CONTROL,
  "cross-origin-resource-policy": "same-origin",
  "x-content-type-options": "nosniff",
  "x-robots-tag": "noindex, noimageindex",
} as const;

export type FramesWindow = { from: Date; to: Date };

/**
 * `?from` and `?to` as ISO times. `to` defaults to now and can't be later; `from` defaults to 24 hours before `to`
 * and is clamped to the 14-day retention.
 */
export function parseFramesWindow(
  params: URLSearchParams,
  now: Date,
): FramesWindow | { error: string } {
  const parse = (name: "from" | "to") => {
    const raw = params.get(name)?.trim();
    if (!raw) return undefined;
    const ms = Date.parse(raw);
    return Number.isFinite(ms) ? new Date(ms) : null;
  };
  const toParam = parse("to");
  const fromParam = parse("from");
  if (toParam === null) return { error: "to is not an ISO 8601 time" };
  if (fromParam === null) return { error: "from is not an ISO 8601 time" };
  const to = new Date(Math.min((toParam ?? now).getTime(), now.getTime()));
  const earliest = now.getTime() - ARCHIVE_RETENTION_MS;
  const from = new Date(
    Math.max((fromParam ?? new Date(to.getTime() - DAY_MS)).getTime(), earliest),
  );
  if (from.getTime() > to.getTime()) return { error: "from must be before to" };
  return { from, to };
}

/** A camera's archived frames in the window, as same-origin URLs. Empty for a camera that isn't archived. */
export async function readCameraFrames(
  db: Database | null,
  camera: Camera,
  { from, to }: FramesWindow,
): Promise<CameraFramesResponse> {
  const archived: ArchivedCamera | null = isArchived(camera) ? camera : null;
  const rows = archived && db ? await camSnapshotsBetween(db, camera.id, from, to) : [];
  return {
    cameraId: camera.id,
    resortSlug: camera.resortSlug,
    archive: archived !== null,
    attribution: camera.attribution,
    attributionUrl: camera.attributionUrl,
    from: from.toISOString(),
    to: to.toISOString(),
    retentionDays: ARCHIVE_RETENTION_DAYS,
    frames: rows.map((row) => ({
      at: row.capturedAt.toISOString(),
      url: archivedFrameUrl(camera.id, row.capturedAt),
      width: row.width,
      height: row.height,
    })),
  };
}
