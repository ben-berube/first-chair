// Writes a made-up webcam archive for local development, so the viewer's timelapse has frames to play without
// network access to the camera hosts or a Vercel Blob token: one drawn frame every 10 minutes of civil daylight over
// the last few days for each archived camera, its sky and snow following the same synthetic storms weather:seed
// writes. Each frame is stamped SYNTHETIC with its local time. The cams job adds real frames alongside them.
//
//   DATABASE_URL=postgres://... pnpm --filter @firstchair/web cams:seed [--camera <id>]... [--days 3] [--yes]
//
// Frames go to the local frame store (apps/web/.blob, or CAMS_LOCAL_BLOB_DIR). Defaults to every camera with
// `archive: true`. Refuses a database that isn't on localhost, or a real Blob store, unless --yes is given.
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";

import {
  archivedCameras,
  cameraById,
  isArchived,
  type ArchivedCamera,
} from "@firstchair/adapters/cameras";
import { createDb, insertCamSnapshot } from "@firstchair/db";
import { getResort } from "@firstchair/resorts";
import { weatherPointsFor } from "@firstchair/weather";
import { syntheticStormSeries } from "@firstchair/weather/testing";

import {
  ARCHIVE_INTERVAL_MINUTES,
  framePathname,
  toFrameInstant,
} from "../src/lib/cameras/archive.ts";
import { isCivilDaylight, longestDaylightGap } from "../src/lib/cameras/daylight.ts";
import { frameStoreFromEnv } from "../src/lib/cameras/frame-store.ts";
import { sha256Hex } from "../src/lib/cameras/grab.ts";
import { syntheticFrame } from "../src/lib/cameras/synthetic-frame.ts";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** Settled snow on the ground before the synthetic week's storms. */
const BASE_DEPTH_CM = 35;

const { values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== "--"),
  options: {
    camera: { type: "string", multiple: true },
    days: { type: "string", default: "3" },
    yes: { type: "boolean", default: false },
  },
});

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL must be set");
  process.exit(1);
}
const host = new URL(url).hostname;
if (!["localhost", "127.0.0.1", "::1"].includes(host) && !values.yes) {
  console.error(`refusing to write a synthetic archive to ${host}; pass --yes if you mean it`);
  process.exit(1);
}
const store = frameStoreFromEnv();
if (!store) {
  console.error("no frame store: unset VERCEL or set CAMS_BLOB_READ_WRITE_TOKEN");
  process.exit(1);
}
if (store.kind !== "local" && !values.yes) {
  console.error(
    "refusing to upload synthetic frames to a real Blob store; pass --yes if you mean it",
  );
  process.exit(1);
}
const days = Number(values.days);
if (!Number.isFinite(days) || days <= 0 || days > 14) {
  console.error("--days must be between 0 and 14");
  process.exit(1);
}

const cameras: readonly ArchivedCamera[] = values.camera
  ? values.camera
      .flatMap((s) => s.split(","))
      .map((id) => {
        const camera = cameraById(id);
        if (!camera || !isArchived(camera)) throw new Error(`not an archived camera: ${id}`);
        return camera;
      })
  : archivedCameras();

/** Hourly snowfall at the weather point nearest the camera's height, and the depth it builds on the ground. */
function snowAt(camera: ArchivedCamera, now: Date) {
  const resort = getResort(camera.resortSlug);
  if (!resort) throw new Error(`unknown resort: ${camera.resortSlug}`);
  const series = syntheticStormSeries({ now, points: weatherPointsFor(resort) });
  const nearest = series.reduce((a, b) =>
    Math.abs(b.elevationM - camera.position[2]) < Math.abs(a.elevationM - camera.position[2])
      ? b
      : a,
  );
  let depth = BASE_DEPTH_CM;
  const hours = nearest.hours.map((h) => {
    depth = depth * 0.995 + (h.snowfallCm ?? 0);
    return { ts: h.ts.getTime(), snowfallCm: h.snowfallCm ?? 0, depthCm: depth };
  });
  return (at: Date) => {
    const i = hours.findIndex((h) => h.ts > at.getTime());
    return hours[(i < 0 ? hours.length : i) - 1] ?? { snowfallCm: 0, depthCm: BASE_DEPTH_CM };
  };
}

const db = createDb(url, { max: 1 });
const now = new Date();
const step = ARCHIVE_INTERVAL_MINUTES * MINUTE_MS;
const from = new Date(Math.ceil((now.getTime() - days * DAY_MS) / step) * step);
try {
  for (const camera of cameras) {
    const resort = getResort(camera.resortSlug)!;
    const [lng, lat] = camera.position;
    const snow = snowAt(camera, now);
    const times: number[] = [];
    for (let t = from.getTime(); t <= now.getTime(); t += step) {
      const at = toFrameInstant(new Date(t));
      if (!isCivilDaylight(at, lat, lng)) continue;
      const { snowfallCm, depthCm } = snow(at);
      const body = syntheticFrame({
        at,
        lat,
        lng,
        timeZone: resort.timezone,
        depthCm,
        snowfallCmPerHour: snowfallCm,
      });
      const pathname = framePathname(camera, at);
      const blobUrl = await store.put(pathname, body);
      await insertCamSnapshot(db, {
        cameraId: camera.id,
        resortSlug: camera.resortSlug,
        capturedAt: at,
        blobUrl,
        width: 640,
        height: 360,
        bytes: body.byteLength,
        sha256: sha256Hex(body),
        fetchedAt: now,
      });
      times.push(at.getTime());
    }
    const gap = longestDaylightGap(times, from, now, lat, lng);
    console.log(
      `${camera.id}: ${times.length} synthetic frames over ${days} days to ${store.kind} store; ` +
        `longest daylight gap ${gap ? Math.round(gap.ms / MINUTE_MS) : 0} min`,
    );
  }
  if (cameras.length === 0) console.log("no cameras have archive: true");
} finally {
  await db.$client.end();
}
