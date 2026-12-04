import { readFileSync } from "node:fs";

import type { Camera } from "@firstchair/adapters";
import type { Page, Route } from "@playwright/test";

import type { ResortCamerasResponse } from "../src/lib/cameras/read";

export const asset = (name: string) =>
  readFileSync(new URL(`./assets/cameras/${name}`, import.meta.url));

/** Cameras the tests make up are served from here. */
export const CAM_ORIGIN = "https://cams.firstchair.test";
export const COPPER_WEBCAMS = "https://www.coppercolorado.com/the-mountain/webcams/";

export function camera(name: string, kind: Camera["kind"], url: string): Camera {
  return {
    id: `copper-mountain-${name.toLowerCase().replaceAll(" ", "-")}`,
    resortSlug: "copper-mountain",
    name,
    kind,
    url,
    position: [-106.17495, 39.46833, 3749],
    bearing: 25,
    fov: 70,
    ...(kind === "jpeg" ? { refreshSeconds: 300 } : {}),
    attribution: "© Copper Mountain Resort",
    attributionUrl: COPPER_WEBCAMS,
  };
}

/** Replaces Copper's registry with `cameras`. */
export async function mockCameras(page: Page, cameras: Camera[]) {
  await page.route("**/api/resorts/copper-mountain/cameras", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        resortSlug: "copper-mountain",
        webcamsUrl: COPPER_WEBCAMS,
        cameras,
      } satisfies ResortCamerasResponse),
    }),
  );
}

const MJPEG_BOUNDARY = "firstchairframe";

function mjpegBody(): Buffer {
  const jpeg = asset("frame.jpg");
  return Buffer.concat([
    Buffer.from(
      `--${MJPEG_BOUNDARY}\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\n\r\n`,
    ),
    jpeg,
    Buffer.from(`\r\n--${MJPEG_BOUNDARY}--\r\n`),
  ]);
}

const HLS_TYPES: Record<string, string> = {
  m3u8: "application/vnd.apple.mpegurl",
  mp4: "video/mp4",
  m4s: "video/iso.segment",
};
const HLS_FILES = new Set(["stream.m3u8", "init.mp4", "segment0.m4s"]);

/**
 * Serves CAM_ORIGIN: a still at /still, an MJPEG stream at /live.mjpg, a VP9 HLS stream at /hls/stream.m3u8 (the
 * bundled Chromium has no H.264), a vendor player at /player.html, /slow which never answers, and 404 for the rest.
 */
export async function serveCameras(page: Page) {
  await page.route(`${CAM_ORIGIN}/**`, (route: Route) => {
    const path = new URL(route.request().url()).pathname;
    const cors = { "access-control-allow-origin": "*" };
    if (path === "/still") {
      return route.fulfill({ contentType: "image/jpeg", body: asset("frame.jpg") });
    }
    if (path === "/live.mjpg") {
      return route.fulfill({
        contentType: `multipart/x-mixed-replace; boundary=${MJPEG_BOUNDARY}`,
        body: mjpegBody(),
      });
    }
    const file = path.slice("/hls/".length);
    if (path.startsWith("/hls/") && HLS_FILES.has(file)) {
      return route.fulfill({
        headers: { ...cors, "content-type": HLS_TYPES[file.split(".").pop()!]! },
        body: asset(file),
      });
    }
    if (path === "/player.html") {
      return route.fulfill({
        contentType: "text/html",
        body: "<body style='margin:0;background:#123;color:#fff;font:16px sans-serif'>Vendor player</body>",
      });
    }
    if (path === "/slow") return new Promise<void>(() => {});
    return route.fulfill({ status: 404, headers: cors, body: "not found" });
  });
}

/**
 * Stands in for the YouTube IFrame Player API: makes a frame and reports ready, or reports error 150 (embedding
 * refused) for the video id "unavailable".
 */
export async function stubYouTube(page: Page) {
  await page.route("https://www.youtube.com/iframe_api", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `
        window.YT = {
          loaded: 1,
          Player: function (el, opts) {
            const frame = document.createElement("iframe");
            frame.title = "YouTube video player";
            frame.dataset.videoId = opts.videoId;
            frame.srcdoc = "<body style='margin:0;background:#300;color:#fff;font:16px sans-serif'>YouTube " + opts.videoId + "</body>";
            el.replaceWith(frame);
            setTimeout(() => {
              if (opts.videoId === "unavailable") opts.events.onError({ data: 150 });
              else opts.events.onReady();
            }, 50);
            this.destroy = () => frame.remove();
          },
        };
        window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady();
      `,
    }),
  );
}
