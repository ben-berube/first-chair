import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDb, type Database } from "./client";
import { runMigrations } from "./migrator";
import { latestRunPerAdapter, latestRunPerJob, pingDatabase, recordAdapterRun } from "./runs";
import { liftStatusSnapshot, snotelDaily, weatherHourly } from "./schema";
import { insertStatusSnapshots, latestStatusSnapshots } from "./status";
import { createMigratedTestDatabase, type TestDatabase } from "./testing";

const adminUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!adminUrl)("database (TEST_DATABASE_URL)", () => {
  let testDb: TestDatabase;
  let db: Database;

  beforeAll(async () => {
    testDb = await createMigratedTestDatabase(adminUrl!);
    db = createDb(testDb.url, { max: 1 });
  });

  afterAll(async () => {
    await db?.$client.end();
    await testDb?.drop();
  });

  it("applies migrations on a fresh database and is idempotent on re-run", async () => {
    await expect(runMigrations(testDb.url)).resolves.toBeUndefined();
    const tables = await db.execute<{ table_name: string }>(
      sql`select table_name from information_schema.tables where table_schema = 'public' order by 1`,
    );
    expect(tables.map((r) => r.table_name)).toEqual([
      "adapter_run",
      "cam_snapshot",
      "lift_status_snapshot",
      "nws_hourly",
      "snotel_daily",
      "snow_report_snapshot",
      "trail_status_snapshot",
      "weather_alert",
      "weather_hourly",
    ]);
  });

  it("appends lift status snapshots with fetch defaults", async () => {
    const observedAt = new Date("2026-12-01T15:00:00Z");
    const rows = [1, 2].map(() => ({
      resortSlug: "copper-mountain",
      sourceId: "american-eagle",
      name: "American Eagle",
      status: "open" as const,
      observedAt,
    }));
    await db.insert(liftStatusSnapshot).values(rows);
    const stored = await db
      .select()
      .from(liftStatusSnapshot)
      .where(eq(liftStatusSnapshot.sourceId, "american-eagle"));
    expect(stored).toHaveLength(2);
    expect(stored[0]?.stale).toBe(false);
    expect(stored[0]?.fetchedAt).toBeInstanceOf(Date);
    expect(stored[0]?.observedAt.toISOString()).toBe(observedAt.toISOString());
  });

  it("upserts weather_hourly on (resort_slug, point, ts)", async () => {
    const ts = new Date("2026-12-01T18:00:00Z");
    const upsert = (snowfallCm: number) =>
      db
        .insert(weatherHourly)
        .values({
          resortSlug: "copper-mountain",
          point: "summit",
          ts,
          snowfallCm,
          source: "open-meteo",
        })
        .onConflictDoUpdate({
          target: [weatherHourly.resortSlug, weatherHourly.point, weatherHourly.ts],
          set: { snowfallCm },
        });
    await upsert(1.5);
    await upsert(4);
    const stored = await db.select().from(weatherHourly);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.snowfallCm).toBe(4);
  });

  it("rejects a duplicate snotel_daily (station_id, date)", async () => {
    const row = { stationId: "415:CO:SNTL", date: "2026-12-01", snowDepthCm: 61 };
    await db.insert(snotelDaily).values(row);
    await expect(db.insert(snotelDaily).values(row)).rejects.toThrow();
  });

  it("returns the latest adapter_run per job and pings", async () => {
    const at = (iso: string, ms = 5) => ({
      startedAt: new Date(iso),
      finishedAt: new Date(new Date(iso).getTime() + ms),
      durationMs: ms,
    });
    await recordAdapterRun(db, { job: "noop", ok: true, ...at("2026-12-01T10:00:00Z") });
    await recordAdapterRun(db, {
      job: "noop",
      ok: false,
      error: "boom",
      ...at("2026-12-01T11:00:00Z"),
    });
    await recordAdapterRun(db, {
      job: "status",
      ok: true,
      counts: { lifts: 24 },
      ...at("2026-12-01T09:00:00Z"),
    });

    await recordAdapterRun(db, {
      job: "status",
      adapter: "copper-mountain",
      ok: true,
      ...at("2026-12-01T09:00:01Z"),
    });

    const latest = await latestRunPerJob(db);
    expect(latest.map((r) => [r.job, r.adapter, r.ok, r.error, r.counts])).toEqual([
      ["noop", null, false, "boom", {}],
      ["status", null, true, null, { lifts: 24 }],
    ]);
    expect((await pingDatabase(db)).latencyMs).toBeGreaterThanOrEqual(0);
  });

  it("returns the latest run, and the latest success, per adapter of a job", async () => {
    const run = (adapter: string, iso: string, ok: boolean, error: string | null = null) =>
      recordAdapterRun(db, {
        job: "status",
        adapter,
        ok,
        error,
        startedAt: new Date(iso),
        finishedAt: new Date(iso),
        durationMs: 0,
      });
    await run("winter-park", "2026-12-01T16:00:00Z", true);
    await run("winter-park", "2026-12-01T16:10:00Z", false, "HTTP 503");
    await run("eldora", "2026-12-01T16:10:00Z", true);
    await recordAdapterRun(db, {
      job: "cams",
      adapter: "eldora",
      ok: false,
      startedAt: new Date("2026-12-01T17:00:00Z"),
      finishedAt: new Date("2026-12-01T17:00:00Z"),
      durationMs: 0,
    });

    const latest = await latestRunPerAdapter(db, "status");
    expect(latest.map((r) => [r.adapter, r.ok, r.error, r.startedAt.toISOString()])).toEqual([
      ["copper-mountain", true, null, "2026-12-01T09:00:01.000Z"],
      ["eldora", true, null, "2026-12-01T16:10:00.000Z"],
      ["winter-park", false, "HTTP 503", "2026-12-01T16:10:00.000Z"],
    ]);
    const successes = await latestRunPerAdapter(db, "status", { okOnly: true });
    expect(successes.find((r) => r.adapter === "winter-park")?.startedAt.toISOString()).toBe(
      "2026-12-01T16:00:00.000Z",
    );
  });

  it("reads back the newest status batch per resort", async () => {
    const batch = (
      fetchedAt: Date,
      lifts: [string, "open" | "closed"][],
      snowCm: number | null,
    ) => ({
      lifts: lifts.map(([sourceId, status]) => ({
        resortSlug: "eldora",
        sourceId,
        name: sourceId,
        status,
        observedAt: fetchedAt,
        fetchedAt,
      })),
      trails: [
        {
          resortSlug: "eldora",
          sourceId: "ambush",
          name: "Ambush",
          status: "open" as const,
          featureId: "way/1",
          featureIds: ["way/1", "way/2"],
          observedAt: fetchedAt,
          fetchedAt,
        },
      ],
      snow:
        snowCm === null
          ? null
          : { resortSlug: "eldora", new24hCm: snowCm, observedAt: fetchedAt, fetchedAt },
    });
    const first = new Date("2026-12-01T15:00:00Z");
    const second = new Date("2026-12-01T15:10:00Z");

    expect(await latestStatusSnapshots(db, "eldora")).toEqual({
      lifts: [],
      trails: [],
      snow: null,
    });
    expect(
      await insertStatusSnapshots(
        db,
        batch(
          first,
          [
            ["corona", "closed"],
            ["caribou", "open"],
          ],
          5,
        ),
      ),
    ).toEqual({ lifts: 2, trails: 1, snow: 1 });
    await insertStatusSnapshots(db, batch(second, [["caribou", "closed"]], null));

    const latest = await latestStatusSnapshots(db, "eldora");
    expect(latest.lifts.map((l) => [l.sourceId, l.status, l.fetchedAt.toISOString()])).toEqual([
      ["caribou", "closed", second.toISOString()],
    ]);
    expect(latest.trails).toHaveLength(1);
    expect(latest.trails[0]).toMatchObject({ featureId: "way/1", featureIds: ["way/1", "way/2"] });
    expect(latest.lifts[0]).toMatchObject({ featureId: null, featureIds: null });
    expect(latest.snow).toMatchObject({ new24hCm: 5, fetchedAt: first });
    expect((await latestStatusSnapshots(db, "copper-mountain")).snow).toBeNull();
  });
});
