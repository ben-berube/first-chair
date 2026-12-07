import type { Camera } from "@firstchair/adapters";

import { refreshDelayMs } from "./frame";
import { FRAME_TIME_HEADER } from "./frame-refresher";

/** A still bigger than this is not a webcam frame. */
export const FRAME_MAX_BYTES = 4 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 8_000;

export type FrameProxyResult =
  | { ok: true; body: Uint8Array; contentType: string; frameTime: Date }
  | { ok: false; status: 404 | 502; error: string };

/** Reads at most `max` bytes, or null if the body is longer. */
async function readCapped(res: Response, max: number): Promise<Uint8Array | null> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) return null;
  if (!res.body) return new Uint8Array(await res.arrayBuffer());
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Fetches a jpeg camera's current still from its host on the server, so the map can draw it into a WebGL texture,
 * which a cross-origin image without CORS headers can't be. Only registry cameras are fetched, by id, so this is not
 * an open proxy. The capture time is the host's Last-Modified where it sends one.
 */
export async function fetchCameraFrame(
  camera: Camera | undefined,
  fetchImpl: typeof fetch = fetch,
  now: () => Date = () => new Date(),
): Promise<FrameProxyResult> {
  if (!camera) return { ok: false, status: 404, error: "unknown camera" };
  if (camera.kind !== "jpeg") return { ok: false, status: 404, error: "camera has no still" };
  let res: Response;
  try {
    res = await fetchImpl(camera.url, {
      headers: { accept: "image/*" },
      cache: "no-store",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, status: 502, error: "camera host unreachable" };
  }
  if (!res.ok) {
    await res.body?.cancel();
    return { ok: false, status: 502, error: `camera host answered ${res.status}` };
  }
  const contentType = res.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
  if (!contentType.startsWith("image/")) {
    await res.body?.cancel();
    return { ok: false, status: 502, error: "camera host didn't send an image" };
  }
  const body = await readCapped(res, FRAME_MAX_BYTES);
  if (!body) return { ok: false, status: 502, error: "frame too large" };
  const modified = Date.parse(res.headers.get("last-modified") ?? "");
  return {
    ok: true,
    body,
    contentType,
    frameTime: Number.isFinite(modified) ? new Date(modified) : now(),
  };
}

/** Cached for one refresh interval; the client asks with a new `t` each interval. */
export const frameCacheControl = (camera: Camera) => {
  const seconds = refreshDelayMs(camera.refreshSeconds) / 1000;
  return `public, max-age=${seconds}, s-maxage=${seconds}, stale-while-revalidate=${seconds}`;
};

export function frameResponse(result: FrameProxyResult, camera: Camera | undefined): Response {
  if (!result.ok) {
    return Response.json(
      { error: result.error },
      { status: result.status, headers: { "cache-control": "no-store" } },
    );
  }
  return new Response(result.body as BodyInit, {
    headers: {
      "content-type": result.contentType,
      "cache-control": camera ? frameCacheControl(camera) : "no-store",
      "x-content-type-options": "nosniff",
      [FRAME_TIME_HEADER]: result.frameTime.toISOString(),
    },
  });
}
