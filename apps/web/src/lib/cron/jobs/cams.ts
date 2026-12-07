import {
  archivedCameras,
  type ArchivedCamera,
} from "@firstchair/adapters/cameras";
import { DUE_TOLERANCE_MS, errorMessage, type ArchivableCameraKind } from "@firstchair/adapters";
import {
  camWritesSince,
  insertCamSnapshot,
  latestCamSnapshots,
  latestRunPerAdapter,
  recordAdapterRun,
  type CamSnapshot,
  type Database,
  type NewAdapterRun,
} from "@firstchair/db";

import { ARCHIVE_INTERVAL_MINUTES, framePathname, toFrameInstant } from "@/lib/cameras/archive";
import { isCivilDaylight } from "@/lib/cameras/daylight";
import {
  FRAME_STORE_MISSING,
  frameStoreFromEnv,
  type FrameStore,
} from "@/lib/cameras/frame-store";
import {
  hlsGrabber,
  isJpeg,
  jpegGrabber,
  jpegSize,
  sha256Hex,
  type FrameGrabber,
  type GrabbedFrame,
} from "@/lib/cameras/grab";
import type { CronJob } from "../types";

/** Every job that writes archived frames; they share one write budget. */
export const CAM_JOBS = ["cams", "cams-hls"] as const;

/**
 * Blob uploads allowed per rolling 30 days. Vercel Hobby includes 2,000 advanced operations a month for the whole
 * project and turns Blob off for everything, the geo build included, once they are spent; 1,500 leaves the rest
 * for publishing. `CAMS_BLOB_WRITE_BUDGET` overrides it, `unlimited` lifts it (on Pro).
 */
export const DEFAULT_WRITE_BUDGET = 1500;
const BUDGET_WINDOW_MS = 30 * 24 * 60 * 60_000;
const INTERVAL_MS = ARCHIVE_INTERVAL_MINUTES * 60_000;
/** A Last-Modified older than this is a host clock or cache problem, not when the frame was taken. */
const MAX_FRAME_AGE_MS = 60 * 60_000;

export function writeBudgetFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): number {
  const raw = env.CAMS_BLOB_WRITE_BUDGET?.trim();
  if (!raw) return DEFAULT_WRITE_BUDGET;
  if (raw === "unlimited") return Number.POSITIVE_INFINITY;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : DEFAULT_WRITE_BUDGET;
}

/** Every 10 minutes from the camera's last attempt, with the same slack the status adapters get. */
export function isCameraDue(lastRunAt: Date | null, now: Date): boolean {
  return !lastRunAt || now.getTime() - lastRunAt.getTime() >= INTERVAL_MS - DUE_TOLERANCE_MS;
}

/**
 * When a frame was taken: the host's Last-Modified when it is plausible, otherwise the fetch, and always after the
 * camera's previous frame so `(camera_id, captured_at)` stays unique.
 */
export function captureTime(frameTime: Date | null, fetchedAt: Date, previous: Date | null): Date {
  const fetched = fetchedAt.getTime();
  const plausible =
    frameTime !== null &&
    frameTime.getTime() <= fetched + 60_000 &&
    fetched - frameTime.getTime() <= MAX_FRAME_AGE_MS;
  let at = plausible ? Math.min(frameTime.getTime(), fetched) : fetched;
  if (previous && at <= previous.getTime()) at = fetched;
  return toFrameInstant(new Date(at));
}

export type CamsJobOptions = {
  /** Which kinds this run archives. The Vercel job takes jpeg stills; the `cams-hls` runner takes HLS. */
  kinds?: readonly ArchivableCameraKind[];
  cameras?: () => readonly ArchivedCamera[];
  grabbers?: Partial<Record<ArchivableCameraKind, FrameGrabber>>;
  store?: () => FrameStore | null;
  writeBudget?: number;
  now?: () => Date;
  concurrency?: number;
};

type CameraCounts = { stored: number; unchanged: number; overBudget: number; bytes: number };
type CameraRun = NewAdapterRun & { counts: CameraCounts };

async function persistRun(db: Database, run: CameraRun): Promise<void> {
  let runId: number | null = null;
  try {
    runId = (await recordAdapterRun(db, run)).id;
  } catch (err) {
    console.error(`[cron:${run.job}] adapter_run write failed for ${run.adapter}`, err);
  }
  console.log(JSON.stringify({ event: "adapter_run", ...run, runId, persisted: runId !== null }));
}

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>) {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * Archives a frame from every allowlisted camera that is in civil daylight and due. A camera whose frame hashes the
 * same as its last archived one (a frozen cam) is skipped without a write. Each camera's attempt is its own
 * `adapter_run` row, which sets when it is next due, so the cron route can tick more often than any camera is grabbed.
 * Writes stop for the rest of the window once the Blob write budget is spent. Without a database nothing is fetched:
 * a frame with no row could never be listed or pruned.
 */
export function createCamsJob(options: CamsJobOptions = {}): CronJob {
  const kinds = options.kinds ?? ["jpeg"];
  return async ({ db, job, startedAt }) => {
    const now = options.now ?? (() => new Date());
    const cameras = (options.cameras ?? archivedCameras)().filter((c) => kinds.includes(c.kind));
    const daylight = cameras.filter(({ position: [lng, lat] }) =>
      isCivilDaylight(startedAt, lat, lng),
    );
    const counts = {
      cameras: cameras.length,
      daylight: daylight.length,
      due: 0,
      stored: 0,
      unchanged: 0,
      failed: 0,
      overBudget: 0,
    };
    if (!db) {
      if (daylight.length) console.warn(`[cron:${job}] no database, so no frames are archived`);
      return { counts };
    }
    if (daylight.length === 0) return { counts };

    const store = (options.store ?? frameStoreFromEnv)();
    if (!store) throw new Error(FRAME_STORE_MISSING);

    const lastRuns = new Map(
      (await latestRunPerAdapter(db, job)).map((run) => [run.adapter, run.startedAt]),
    );
    const due = daylight.filter((c) => isCameraDue(lastRuns.get(c.id) ?? null, startedAt));
    counts.due = due.length;
    if (due.length === 0) return { counts };

    const budget = options.writeBudget ?? writeBudgetFromEnv();
    let remaining = Number.isFinite(budget)
      ? budget - (await camWritesSince(db, CAM_JOBS, new Date(startedAt.getTime() - BUDGET_WINDOW_MS)))
      : budget;
    if (remaining <= 0) {
      counts.overBudget = due.length;
      console.warn(`[cron:${job}] Blob write budget of ${budget} per 30 days is spent`);
      return { counts: { ...counts, budgetLeft: 0 } };
    }

    const previous = await latestCamSnapshots(
      db,
      due.map((c) => c.id),
    );
    const grabbers: Partial<Record<ArchivableCameraKind, FrameGrabber>> = {
      jpeg: jpegGrabber(),
      hls: hlsGrabber(),
      ...options.grabbers,
    };

    const archive = async (camera: ArchivedCamera): Promise<CameraRun> => {
      const begun = now();
      const result: CameraCounts = { stored: 0, unchanged: 0, overBudget: 0, bytes: 0 };
      let error: string | null = null;
      try {
        const grab = grabbers[camera.kind];
        if (!grab) throw new Error(`no grabber for ${camera.kind}`);
        const frame: GrabbedFrame = await grab(camera);
        const fetchedAt = now();
        if (!isJpeg(frame.body)) throw new Error("camera host didn't send a JPEG");
        const sha256 = sha256Hex(frame.body);
        const last: CamSnapshot | undefined = previous.get(camera.id);
        if (last?.sha256 === sha256) {
          result.unchanged = 1;
        } else if (remaining <= 0) {
          result.overBudget = 1;
        } else {
          remaining -= 1;
          const capturedAt = captureTime(frame.frameTime, fetchedAt, last?.capturedAt ?? null);
          const blobUrl = await store.put(framePathname(camera, capturedAt), frame.body);
          const size = jpegSize(frame.body);
          try {
            const row = await insertCamSnapshot(db, {
              cameraId: camera.id,
              resortSlug: camera.resortSlug,
              capturedAt,
              blobUrl,
              width: size?.width ?? null,
              height: size?.height ?? null,
              bytes: frame.body.byteLength,
              sha256,
              fetchedAt,
            });
            if (row) result.stored = 1;
            else result.unchanged = 1;
          } catch (err) {
            await store.del([blobUrl]).catch(() => {});
            throw err;
          }
          result.bytes = frame.body.byteLength;
        }
      } catch (err) {
        error = errorMessage(err);
      }
      const finishedAt = now();
      return {
        job,
        adapter: camera.id,
        startedAt: begun,
        finishedAt,
        durationMs: finishedAt.getTime() - begun.getTime(),
        ok: error === null,
        error,
        counts: result,
      };
    };

    const runs = await mapLimit(due, options.concurrency ?? 4, archive);
    await Promise.all(runs.map((run) => persistRun(db, run)));
    for (const run of runs) {
      counts.stored += run.counts.stored;
      counts.unchanged += run.counts.unchanged;
      counts.overBudget += run.counts.overBudget;
      if (!run.ok) counts.failed += 1;
    }
    return {
      counts: Number.isFinite(remaining) ? { ...counts, budgetLeft: remaining } : counts,
    };
  };
}

/** Allowlisted jpeg webcams into the snapshot archive (HLS cameras are grabbed by the `cams-hls` runner). */
export const cams = createCamsJob();
