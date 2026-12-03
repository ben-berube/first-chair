import type { CameraKind } from "./schema.ts";

const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "youtu.be",
]);

const VIDEO_ID = /^[\w-]{11}$/;

function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** The video id in a YouTube embed, watch, live, or short link, or null for anything else. */
export function youtubeVideoId(url: string): string | null {
  const u = parse(url);
  if (!u || !YOUTUBE_HOSTS.has(u.hostname)) return null;
  const segments = u.pathname.split("/").filter(Boolean);
  const id =
    u.hostname === "youtu.be"
      ? segments[0]
      : segments[0] === "watch"
        ? u.searchParams.get("v")
        : ["embed", "live", "shorts", "v"].includes(segments[0] ?? "")
          ? segments[1]
          : undefined;
  return id && VIDEO_ID.test(id) ? id : null;
}

/**
 * What a camera URL is, read from its shape: a YouTube link, an HLS playlist, an MJPEG stream, a still image, or a
 * player page that only works framed. Null when the shape doesn't say, which is common for a vendor's still endpoint
 * with no extension; the registry's declared kind then stands.
 */
export function inferCameraKind(url: string): CameraKind | null {
  const u = parse(url);
  if (!u) return null;
  if (YOUTUBE_HOSTS.has(u.hostname)) return "youtube";
  const path = u.pathname.toLowerCase();
  if (path.endsWith(".m3u8")) return "hls";
  if (
    /\.(mjpe?g|cgi)$/.test(path) ||
    path.includes("mjpg/video") ||
    u.searchParams.get("action") === "stream"
  ) {
    return "mjpeg";
  }
  if (/\.(jpe?g|png|webp)$/.test(path) || /\/(snapshot|poster|frames)\//.test(path)) return "jpeg";
  if (/\.(html?|php)$/.test(path) || /\/(embed|player)(\/|$)/.test(path)) return "iframe";
  return null;
}
