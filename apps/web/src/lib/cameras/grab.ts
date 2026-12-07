import { spawn } from "node:child_process";
import { createHash } from "node:crypto";

import type { ArchivedCamera } from "@firstchair/adapters/cameras";

import { FRAME_MAX_BYTES, fetchCameraFrame } from "./proxy";

/** One still taken from a camera. `frameTime` is the host's Last-Modified, when it sent one. */
export type GrabbedFrame = { body: Uint8Array; frameTime: Date | null };

export type FrameGrabber = (camera: ArchivedCamera) => Promise<GrabbedFrame>;

const HLS_TIMEOUT_MS = 20_000;

export const isJpeg = (bytes: Uint8Array) =>
  bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

export const sha256Hex = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** Width and height from a JPEG's first start-of-frame marker, or null when there is none. */
export function jpegSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (!isJpeg(bytes)) return null;
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) return null;
    const marker = bytes[i + 1]!;
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      i += 2;
      continue;
    }
    const length = (bytes[i + 2]! << 8) | bytes[i + 3]!;
    const isSof = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isSof) {
      return {
        height: (bytes[i + 5]! << 8) | bytes[i + 6]!,
        width: (bytes[i + 7]! << 8) | bytes[i + 8]!,
      };
    }
    i += 2 + length;
  }
  return null;
}

/** A jpeg camera's still, through the same capped, time-limited fetch the map's frame proxy uses. */
export function jpegGrabber(fetchImpl: typeof fetch = fetch): FrameGrabber {
  return async (camera) => {
    const fetchedAt = new Date();
    const result = await fetchCameraFrame(camera, fetchImpl, () => fetchedAt);
    if (!result.ok) throw new Error(result.error);
    return {
      body: result.body,
      frameTime: result.frameTime === fetchedAt ? null : result.frameTime,
    };
  };
}

/**
 * One frame from the live edge of an HLS stream, decoded by ffmpeg. Too heavy for a Vercel function, so this runs on
 * the `cams-hls` GitHub Actions runner, which has ffmpeg installed.
 */
export function hlsGrabber(
  options: { ffmpeg?: string; timeoutMs?: number; protocols?: string } = {},
): FrameGrabber {
  const ffmpeg = options.ffmpeg ?? process.env.FFMPEG_PATH ?? "ffmpeg";
  const timeoutMs = options.timeoutMs ?? HLS_TIMEOUT_MS;
  return (camera) =>
    new Promise<GrabbedFrame>((resolvePromise, reject) => {
      const args = [
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        "-protocol_whitelist",
        options.protocols ?? "https,tls,tcp,crypto",
        "-rw_timeout",
        String(Math.min(timeoutMs, 10_000) * 1000),
        "-live_start_index",
        "-1",
        "-i",
        camera.url,
        "-frames:v",
        "1",
        "-q:v",
        "3",
        "-f",
        "image2pipe",
        "-c:v",
        "mjpeg",
        "pipe:1",
      ];
      const child = spawn(ffmpeg, args, { stdio: ["ignore", "pipe", "pipe"] });
      const chunks: Buffer[] = [];
      let size = 0;
      let stderr = "";
      let settled = false;
      const finish = (error: Error | null) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) {
          child.kill("SIGKILL");
          reject(error);
          return;
        }
        const body = new Uint8Array(Buffer.concat(chunks));
        if (!isJpeg(body))
          reject(new Error(`ffmpeg returned no frame${stderr ? `: ${stderr}` : ""}`));
        else resolvePromise({ body, frameTime: null });
      };
      const timer = setTimeout(
        () => finish(new Error(`ffmpeg took longer than ${timeoutMs} ms`)),
        timeoutMs,
      );
      child.stdout.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > FRAME_MAX_BYTES) finish(new Error("frame too large"));
        else chunks.push(chunk);
      });
      child.stderr.on("data", (chunk: Buffer) => {
        stderr = (stderr + chunk.toString()).slice(-500).trim();
      });
      child.on("error", (err) => finish(new Error(`ffmpeg failed to start: ${err.message}`)));
      child.on("close", (code) => {
        if (code === 0) finish(null);
        else finish(new Error(`ffmpeg exited ${code}${stderr ? `: ${stderr}` : ""}`));
      });
    });
}
