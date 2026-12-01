import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDb, type Database } from "./client";
import { runMigrations } from "./migrator";
import { latestRunPerJob, pingDatabase, recordAdapterRun } from "./runs";
import { liftStatusSnapshot, snotelDaily, weatherHourly } from "./schema";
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
      "snotel_daily",
      "snow_report_snapshot",
      "trail_status_snapshot",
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

    const latest = await latestRunPerJob(db);
    expect(latest.map((r) => [r.job, r.ok, r.error, r.counts])).toEqual([
      ["noop", false, "boom", {}],
      ["status", true, null, { lifts: 24 }],
    ]);
    expect((await pingDatabase(db)).latencyMs).toBeGreaterThanOrEqual(0);
  });
});
