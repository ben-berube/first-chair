import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  camSnapshotsBefore,
  camSnapshotsBetween,
  camWritesSince,
  deleteCamSnapshots,
  insertCamSnapshot,
  latestCamSnapshots,
} from "./cams";
import { createDb, type Database } from "./client";
import { recordAdapterRun } from "./runs";
import { createMigratedTestDatabase, type TestDatabase } from "./testing";

const adminUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!adminUrl)("cam snapshots (TEST_DATABASE_URL)", () => {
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

  const frame = (cameraId: string, iso: string, sha256 = iso) => ({
    cameraId,
    resortSlug: "copper-mountain",
    capturedAt: new Date(iso),
    blobUrl: `local:cams/copper-mountain/${cameraId}/${iso}.jpg`,
    bytes: 1000,
    sha256,
  });

  it("stores frames once per camera and instant, and reads them back by window and newest", async () => {
    expect(await insertCamSnapshot(db, frame("cam-a", "2026-12-01T15:00:00Z"))).toMatchObject({
      cameraId: "cam-a",
    });
    expect(await insertCamSnapshot(db, frame("cam-a", "2026-12-01T15:00:00Z"))).toBeNull();
    await insertCamSnapshot(db, frame("cam-a", "2026-12-01T15:10:00Z"));
    await insertCamSnapshot(db, frame("cam-a", "2026-12-01T15:20:00Z"));
    await insertCamSnapshot(db, frame("cam-b", "2026-12-01T14:00:00Z"));

    const window = await camSnapshotsBetween(
      db,
      "cam-a",
      new Date("2026-12-01T15:05:00Z"),
      new Date("2026-12-01T15:20:00Z"),
    );
    expect(window.map((r) => r.capturedAt.toISOString())).toEqual([
      "2026-12-01T15:10:00.000Z",
      "2026-12-01T15:20:00.000Z",
    ]);

    const latest = await latestCamSnapshots(db, ["cam-a", "cam-b", "cam-c"]);
    expect([...latest.keys()].sort()).toEqual(["cam-a", "cam-b"]);
    expect(latest.get("cam-a")?.capturedAt.toISOString()).toBe("2026-12-01T15:20:00.000Z");
    expect(await latestCamSnapshots(db, [])).toEqual(new Map());
  });

  it("finds and deletes frames older than a cutoff", async () => {
    const old = await camSnapshotsBefore(db, new Date("2026-12-01T15:05:00Z"), 10);
    expect(old).toHaveLength(2);
    expect(old[0]?.blobUrl).toContain("cam-b");
    expect(
      await deleteCamSnapshots(
        db,
        old.map((r) => r.id),
      ),
    ).toBe(2);
    expect(await camSnapshotsBefore(db, new Date("2026-12-01T15:05:00Z"), 10)).toEqual([]);
    expect(await deleteCamSnapshots(db, [])).toBe(0);
  });

  it("sums the frames the camera jobs wrote since a moment", async () => {
    const run = (job: string, adapter: string | null, iso: string, stored: number) =>
      recordAdapterRun(db, {
        job,
        adapter,
        ok: true,
        startedAt: new Date(iso),
        finishedAt: new Date(iso),
        durationMs: 0,
        counts: { stored },
      });
    await run("cams", "cam-a", "2026-11-01T15:00:00Z", 1);
    await run("cams", "cam-a", "2026-12-01T15:00:00Z", 1);
    await run("cams", "cam-b", "2026-12-01T15:00:00Z", 0);
    await run("cams-hls", "cam-h", "2026-12-01T15:10:00Z", 1);
    await run("cams", null, "2026-12-01T15:00:00Z", 2);
    await run("status", "copper-mountain", "2026-12-01T15:00:00Z", 5);

    const since = new Date("2026-11-15T00:00:00Z");
    expect(await camWritesSince(db, ["cams", "cams-hls"], since)).toBe(2);
    expect(await camWritesSince(db, ["cams"], new Date("2026-10-01T00:00:00Z"))).toBe(2);
    expect(await camWritesSince(db, ["nothing"], since)).toBe(0);
  });
});
