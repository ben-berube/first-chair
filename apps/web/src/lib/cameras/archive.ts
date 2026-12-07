/** How long archived frames are kept, in Blob and in `cam_snapshot`. */
export const ARCHIVE_RETENTION_DAYS = 14;
/** The cadence the `cams` job aims for during civil daylight. The Hobby schedule's 15-minute ticks cap it at 15. */
export const ARCHIVE_INTERVAL_MINUTES = 10;
/** The viewer shows an archived frame only when one was captured this close to the moment asked for. */
export const NEAREST_FRAME_MS = 30 * 60_000;

const DAY_MS = 24 * 60 * 60_000;
export const ARCHIVE_RETENTION_MS = ARCHIVE_RETENTION_DAYS * DAY_MS;

/** One archived frame as the frames API lists it. `url` is this app's, never the Blob store's. */
export type ArchiveFrame = {
  at: string;
  url: string;
  width: number | null;
  height: number | null;
};

export type CameraFramesResponse = {
  cameraId: string;
  resortSlug: string;
  /** False for a camera that is not on the archive allowlist; it then has no frames. */
  archive: boolean;
  /** Shown on every frame. */
  attribution: string;
  attributionUrl: string;
  from: string;
  to: string;
  retentionDays: number;
  frames: ArchiveFrame[];
};

const KEY = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/;

/** `2026-12-07T17:00:00Z` as `20261207T170000Z`: ISO 8601 basic format, safe in a path without escaping. */
export function frameKey(at: Date): string {
  return `${at.toISOString().slice(0, 19).replaceAll("-", "").replaceAll(":", "")}Z`;
}

export function parseFrameKey(key: string): Date | null {
  const m = KEY.exec(key);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m;
  const at = new Date(`${y}-${mo}-${d}T${h}:${mi}:${s}Z`);
  return Number.isNaN(at.getTime()) || frameKey(at) !== key ? null : at;
}

/** Frames are stored and keyed to the second. */
export const toFrameInstant = (at: Date) => new Date(Math.floor(at.getTime() / 1000) * 1000);

/** Where a frame lives in Blob: `cams/<slug>/<camId>/<iso>.jpg`. */
export function framePathname(camera: { resortSlug: string; id: string }, at: Date): string {
  return `cams/${camera.resortSlug}/${camera.id}/${frameKey(at)}.jpg`;
}

/** The same-origin URL the viewer loads a frame from. */
export function archivedFrameUrl(cameraId: string, at: Date): string {
  return `/api/cameras/${encodeURIComponent(cameraId)}/frames/${frameKey(at)}.jpg`;
}

/**
 * Index of the frame nearest `t` in ascending `times`, or -1 when none is within `windowMs`. Ties go to the earlier
 * frame, so the viewer never shows a picture taken after the moment it is labelled with when an earlier one is as close.
 */
export function nearestFrameIndex(
  times: readonly number[],
  t: number,
  windowMs: number = NEAREST_FRAME_MS,
): number {
  if (times.length === 0) return -1;
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (times[mid]! < t) lo = mid + 1;
    else hi = mid;
  }
  const after = lo < times.length ? lo : -1;
  const before = lo > 0 ? lo - 1 : -1;
  let best = after;
  if (before >= 0 && (after < 0 || t - times[before]! <= times[after]! - t)) best = before;
  return best >= 0 && Math.abs(times[best]! - t) <= windowMs ? best : -1;
}
