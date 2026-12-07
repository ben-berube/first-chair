import type { CameraKind } from "@firstchair/adapters";

export const CAMERA_KIND_LABEL: Record<CameraKind, string> = {
  jpeg: "JPEG",
  mjpeg: "MJPEG",
  hls: "HLS",
  youtube: "YouTube",
  iframe: "iframe",
};

export const CAMERA_KIND_TITLE: Record<CameraKind, string> = {
  jpeg: "A still image the resort replaces every few minutes",
  mjpeg: "A motion JPEG stream",
  hls: "A live HLS video stream",
  youtube: "A YouTube live stream",
  iframe: "The camera vendor's own player",
};

/** Kinds the panel can show a thumbnail for without opening a stream. */
export const hasThumbnail = (kind: CameraKind) => kind === "jpeg";

const DEFAULT_REFRESH_SECONDS = 300;
/** Never poll a still faster than this, whatever the registry says. */
const MIN_REFRESH_SECONDS = 30;

export const refreshDelayMs = (refreshSeconds: number | undefined) =>
  Math.max(MIN_REFRESH_SECONDS, refreshSeconds ?? DEFAULT_REFRESH_SECONDS) * 1000;

/**
 * The still's URL with a cache-busting parameter that changes once per refresh interval, so a reload asks the
 * resort's server for the new frame instead of reusing the browser's copy, and a re-render inside one interval
 * doesn't refetch.
 */
export function frameUrl(url: string, nowMs: number, refreshSeconds: number | undefined): string {
  const u = new URL(url);
  u.searchParams.set("_fc", String(Math.floor(nowMs / refreshDelayMs(refreshSeconds))));
  return u.toString();
}

/**
 * The still through this app's frame proxy, which the map needs because a WebGL texture can't come from a host that
 * sends no CORS headers. `t` changes once per refresh interval, like `frameUrl`'s parameter.
 */
export function proxiedFrameUrl(
  camera: { resortSlug: string; id: string; refreshSeconds?: number | undefined },
  nowMs: number,
): string {
  const bucket = Math.floor(nowMs / refreshDelayMs(camera.refreshSeconds));
  return `/api/resorts/${encodeURIComponent(camera.resortSlug)}/cameras/${encodeURIComponent(camera.id)}/frame?t=${bucket}`;
}

/** An https page can't load a plain http camera; the browser blocks it as mixed content. */
export const isMixedContent = (url: string, pageProtocol: string) =>
  pageProtocol === "https:" && url.startsWith("http:");

const timeFormats = new Map<string, Intl.DateTimeFormat>();

/** "10:42 AM" in the resort's time zone. */
export function formatFrameTime(ms: number, timeZone: string): string {
  let f = timeFormats.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" });
    timeFormats.set(timeZone, f);
  }
  return f.format(ms);
}

const dateTimeFormats = new Map<string, Intl.DateTimeFormat>();

/** "Mon 10:42 AM" in the resort's time zone, for archived frames that may be days old. */
export function formatFrameDateTime(ms: number, timeZone: string): string {
  let f = dateTimeFormats.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
    });
    dateTimeFormats.set(timeZone, f);
  }
  return f.format(ms);
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;

/** "facing NE" for a bearing in degrees. */
export const facing = (bearing: number) => `facing ${COMPASS[Math.round(bearing / 45) % 8]}`;
