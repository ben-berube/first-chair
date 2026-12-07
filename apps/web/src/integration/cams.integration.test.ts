import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { cameraById, type ArchivedCamera } from "@firstchair/adapters/cameras";
import { getDb, latestRunPerAdapter } from "@firstchair/db";
import { createMigratedTestDatabase, type TestDatabase } from "@firstchair/db/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { GET as frameImage } from "@/app/api/cameras/[id]/frames/[frame]/route";
import { GET as framesList } from "@/app/api/cameras/[id]/frames/route";
import { nearestFrameIndex, type CameraFramesResponse } from "@/lib/cameras/archive";
import { isCivilDaylight, longestDaylightGap } from "@/lib/cameras/daylight";
import { isJpeg, type FrameGrabber } from "@/lib/cameras/grab";
import { syntheticFrame } from "@/lib/cameras/synthetic-frame";
import { createCamsJob } from "@/lib/cron/jobs/cams";
import { createPruneJob } from "@/lib/cron/jobs/prune";
import { runCronJob } from "@/lib/cron/run";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const UNION_PEAK = "copper-mountain-union-peak";
const camera = cameraById(UNION_PEAK) as ArchivedCamera;
const [LNG, LAT] = camera.position;

/** The Hobby schedule in vercel.json: `*\/15 6-20 * * *` in America/Denver (UTC-7 in winter). */
function hobbyTicks(fromIso: string, toIso: string): Date[] {
  const ticks: Date[] = [];
  for (let t = Date.parse(fromIso); t <= Date.parse(toIso); t += 15 * MINUTE) {
    const denverHour = new Date(t - 7 * HOUR).getUTCHours();
    if (denverHour >= 6 && denverHour <= 20) ticks.push(new Date(t));
  }
  return ticks;
}

/** A camera host whose still changes every grab and says it was taken a minute before. */
const changingCamera =
  (tick: () => Date): FrameGrabber =>
  async () => {
    const at = tick();
    return {
      body: syntheticFrame({
        at,
        lat: LAT,
        lng: LNG,
        timeZone: "America/Denver",
        width: 160,
        height: 90,
      }),
      frameTime: new Date(at.getTime() - MINUTE),
    };
  };

const adminUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!adminUrl)("webcam archive against Postgres (TEST_DATABASE_URL)", () => {
  let testDb: TestDatabase;
  let blobDir: string;

  beforeAll(async () => {
    testDb = await createMigratedTestDatabase(adminUrl!);
    blobDir = await mkdtemp(join(tmpdir(), "cams-archive-"));
    vi.stubEnv("DATABASE_URL", testDb.url);
    vi.stubEnv("CAMS_LOCAL_BLOB_DIR", blobDir);
    vi.stubEnv("CAMS_BLOB_READ_WRITE_TOKEN", "");
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("GITHUB_ACTIONS", "");
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterAll(async () => {
    await getDb().$client.end();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    vi.useRealTimers();
    await testDb?.drop();
    await rm(blobDir, { recursive: true, force: true });
  });

  async function tickAt(
    at: Date,
    grab: FrameGrabber = changingCamera(() => at),
    writeBudget?: number,
  ) {
    const job = createCamsJob({
      cameras: () => [camera],
      grabbers: { jpeg: grab },
      now: () => at,
      ...(writeBudget === undefined ? {} : { writeBudget }),
    });
    return runCronJob("cams", job, getDb(), () => at);
  }

  async function listFrames(id: string, query: string) {
    const res = await framesList(
      new Request(`http://localhost/api/cameras/${id}/frames?${query}`),
      {
        params: Promise.resolve({ id }),
      },
    );
    return { status: res.status, body: (await res.json()) as CameraFramesResponse };
  }

  // Yesterday 06:00 to today 10:00 in Denver, relative to "now" below.
  const ticks = hobbyTicks("2026-11-30T13:00:00Z", "2026-12-01T17:00:00Z");
  const now = new Date("2026-12-01T17:00:30Z");

  it("archives Copper's summit cam through a day and a half of the Hobby schedule, in daylight only", async () => {
    let stored = 0;
    let dark = 0;
    for (const at of ticks) {
      const run = await tickAt(at);
      expect(run.ok, run.error ?? "").toBe(true);
      stored += run.counts.stored ?? 0;
      if (run.counts.daylight === 0) dark += 1;
    }
    expect(stored).toBeGreaterThan(55);
    expect(dark).toBeGreaterThan(0);
    const [summit] = await latestRunPerAdapter(getDb(), "cams");
    expect(summit).toMatchObject({ adapter: UNION_PEAK, ok: true, counts: { stored: 1 } });
    const files = await readdir(join(blobDir, "cams/copper-mountain", UNION_PEAK));
    expect(files.length).toBe(stored);
    expect(files.every((f) => /^\d{8}T\d{6}Z\.jpg$/.test(f))).toBe(true);
  });

  it("plays yesterday's daylight at 12x without a gap longer than 30 minutes", async () => {
    vi.useFakeTimers({ now, toFake: ["Date"] });
    // Midnight to midnight in Denver.
    const from = new Date("2026-11-30T07:00:00Z");
    const to = new Date("2026-12-01T07:00:00Z");
    const { status, body } = await listFrames(
      UNION_PEAK,
      `from=${from.toISOString()}&to=${to.toISOString()}`,
    );
    expect(status).toBe(200);
    expect(body).toMatchObject({ archive: true, attribution: "© Copper Mountain Resort" });
    const times = body.frames.map((f) => Date.parse(f.at));
    expect(times.length).toBeGreaterThan(35);
    for (const t of times) expect(isCivilDaylight(new Date(t), LAT, LNG)).toBe(true);

    const gap = longestDaylightGap(times, from, to, LAT, LNG)!;
    expect(gap.ms).toBeLessThanOrEqual(30 * MINUTE);

    // 12x is 12 timeline hours a second; at 60 frames a second each frame moves t by 12 minutes.
    let shown = 0;
    for (let t = from.getTime(); t <= to.getTime(); t += 12 * MINUTE) {
      if (!isCivilDaylight(new Date(t), LAT, LNG)) continue;
      expect(nearestFrameIndex(times, t), new Date(t).toISOString()).toBeGreaterThanOrEqual(0);
      shown += 1;
    }
    expect(shown).toBeGreaterThan(45);
  });

  it("finds yesterday noon's frame and serves it same-origin only", async () => {
    vi.useFakeTimers({ now, toFake: ["Date"] });
    const noon = Date.parse("2026-11-30T19:00:00Z");
    const { body } = await listFrames(UNION_PEAK, "from=2026-11-30T07:00:00Z");
    const i = nearestFrameIndex(
      body.frames.map((f) => Date.parse(f.at)),
      noon,
    );
    const frame = body.frames[i]!;
    expect(Math.abs(Date.parse(frame.at) - noon)).toBeLessThanOrEqual(8 * MINUTE);
    expect(frame).toMatchObject({ width: 160, height: 90 });
    expect(frame.url).toMatch(
      new RegExp(`^/api/cameras/${UNION_PEAK}/frames/\\d{8}T\\d{6}Z\\.jpg$`),
    );

    const key = frame.url.split("/").pop()!;
    const res = await frameImage(new Request(`http://localhost${frame.url}`), {
      params: Promise.resolve({ id: UNION_PEAK, frame: key }),
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    expect(isJpeg(new Uint8Array(await res.arrayBuffer()))).toBe(true);
  });

  it("answers unknown, unarchived, and malformed requests without leaking frames", async () => {
    vi.useFakeTimers({ now, toFake: ["Date"] });
    expect((await listFrames("nope", "")).status).toBe(404);
    expect((await listFrames(UNION_PEAK, "from=yesterday")).status).toBe(400);
    expect(
      (await listFrames(UNION_PEAK, "from=2026-12-01T10:00:00Z&to=2026-12-01T09:00:00Z")).status,
    ).toBe(400);
    const other = await listFrames("copper-mountain-center-village", "");
    expect(other.body).toMatchObject({ archive: false, frames: [] });

    const image = (id: string, frame: string) =>
      frameImage(new Request(`http://localhost/api/cameras/${id}/frames/${frame}`), {
        params: Promise.resolve({ id, frame }),
      });
    expect((await image("copper-mountain-center-village", "20261130T190000Z.jpg")).status).toBe(
      404,
    );
    expect((await image(UNION_PEAK, "..%2F..%2Fetc.jpg")).status).toBe(404);
    expect((await image(UNION_PEAK, "20261130T190000Z.png")).status).toBe(404);
    expect((await image(UNION_PEAK, "20261130T031500Z.jpg")).status).toBe(404);
  });

  it("skips the write when a frozen camera sends the same frame again", async () => {
    const frozen = syntheticFrame({
      at: new Date("2026-12-01T17:14:00Z"),
      lat: LAT,
      lng: LNG,
      timeZone: "America/Denver",
      width: 160,
      height: 90,
    });
    const grab: FrameGrabber = async () => ({ body: frozen, frameTime: null });
    const first = await tickAt(new Date("2026-12-01T17:15:00Z"), grab);
    const second = await tickAt(new Date("2026-12-01T17:30:00Z"), grab);
    const third = await tickAt(new Date("2026-12-01T17:45:00Z"), grab);
    expect([first, second, third].map((r) => [r.counts.stored, r.counts.unchanged])).toEqual([
      [1, 0],
      [0, 1],
      [0, 1],
    ]);
  });

  it("stops writing once the rolling Blob budget is spent", async () => {
    const run = await tickAt(new Date("2026-12-01T18:00:00Z"), undefined, 10);
    expect(run.ok).toBe(true);
    expect(run.counts).toMatchObject({ due: 1, stored: 0, overBudget: 1, budgetLeft: 0 });
  });

  it("prunes frames past the 14-day retention, blob and row", async () => {
    const prune = createPruneJob({ now: () => new Date("2026-12-15T15:00:00Z"), batchSize: 25 });
    const run = await runCronJob("prune", prune, getDb());
    expect(run.ok, run.error ?? "").toBe(true);
    expect(run.counts.camSnapshots).toBeGreaterThan(20);
    expect(run.counts.batches).toBeGreaterThan(1);

    vi.useFakeTimers({ now: new Date("2026-12-15T15:00:00Z"), toFake: ["Date"] });
    const left = await listFrames(UNION_PEAK, "from=2026-12-01T15:00:00Z");
    for (const f of left.body.frames) {
      expect(Date.parse(f.at)).toBeGreaterThanOrEqual(Date.parse("2026-12-01T15:00:00Z"));
    }
    const files = await readdir(join(blobDir, "cams/copper-mountain", UNION_PEAK));
    expect(files.length).toBe(left.body.frames.length);
  });
});
