import {
  getDb,
  insertStatusSnapshots,
  latestRunPerAdapter,
  latestStatusSnapshots,
} from "@firstchair/db";
import { createMigratedTestDatabase, type TestDatabase } from "@firstchair/db/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { GET as cron } from "@/app/api/cron/[job]/route";
import { GET as health } from "@/app/api/health/route";
import { GET as resortStatus } from "@/app/api/resorts/[slug]/status/route";
import type { HealthReport } from "@/lib/health";
import type { ResortStatusResponse } from "@/lib/status/read";
import { toSnapshotRows } from "@/lib/status/snapshots";

// Stand-in registry: two working adapters and one that always throws, none touching the network.
vi.mock("@firstchair/adapters", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@firstchair/adapters")>();
  const lifts = (...names: string[]) =>
    names.map((name) => ({
      sourceId: name.toLowerCase().replace(/ /g, "-"),
      name,
      status: "open" as const,
    }));
  const adapters = [
    actual.defineAdapter({
      slug: "copper-mountain",
      fetchStatus: () => ({
        lifts: lifts("American Eagle", "Super Bee"),
        trails: [
          {
            sourceId: "bouncer",
            name: "Bouncer",
            status: "groomed" as const,
            raw: "Groomed",
            zone: "East",
            difficulty: "green" as const,
          },
        ],
        snow: { new24h: 12.7, baseDepth: 81 },
      }),
    }),
    actual.defineAdapter({
      slug: "winter-park",
      fetchStatus: () => {
        throw new Error("winter-park: feed returned 0 lifts");
      },
    }),
    actual.defineAdapter({
      slug: "eldora",
      fetchStatus: () => ({ lifts: lifts("Corona"), trails: [] }),
    }),
  ];
  return {
    ...actual,
    ADAPTERS: adapters,
    hasAdapter: (slug: string) => adapters.some((a) => a.slug === slug),
    getAdapter: (slug: string) => adapters.find((a) => a.slug === slug) ?? actual.nullAdapter(slug),
  };
});

const adminUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!adminUrl)(
  "status job, read API, and health against Postgres (TEST_DATABASE_URL)",
  () => {
    let testDb: TestDatabase;

    beforeAll(async () => {
      testDb = await createMigratedTestDatabase(adminUrl!);
      vi.stubEnv("DATABASE_URL", testDb.url);
      vi.stubEnv("CRON_SECRET", "integration-secret");
      vi.spyOn(console, "log").mockImplementation(() => {});
      vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterAll(async () => {
      await getDb().$client.end();
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
      await testDb?.drop();
    });

    const runStatusJob = () =>
      cron(
        new Request("http://localhost/api/cron/status", {
          headers: { authorization: "Bearer integration-secret" },
        }),
        { params: Promise.resolve({ job: "status" }) },
      );

    const readStatus = async (slug: string) => {
      const res = await resortStatus(new Request(`http://localhost/api/resorts/${slug}/status`), {
        params: Promise.resolve({ slug }),
      });
      expect(res.status).toBe(200);
      return (await res.json()) as ResortStatusResponse;
    };

    it("writes snapshots for the working adapters and records the throwing one in adapter_run", async () => {
      const res = await runStatusJob();
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        job: "status",
        ok: true,
        persisted: true,
        counts: { adapters: 3, due: 3, ok: 2, failed: 1, lifts: 3, trails: 1, snow: 1 },
      });

      const db = getDb();
      expect((await latestStatusSnapshots(db, "copper-mountain")).lifts).toHaveLength(2);
      expect((await latestStatusSnapshots(db, "eldora")).lifts).toHaveLength(1);
      expect(await latestStatusSnapshots(db, "winter-park")).toEqual({
        lifts: [],
        trails: [],
        snow: null,
      });

      const runs = await latestRunPerAdapter(db, "status");
      expect(runs.map((r) => [r.adapter, r.ok, r.error, r.counts])).toEqual([
        ["copper-mountain", true, null, { lifts: 2, trails: 1, snow: 1 }],
        ["eldora", true, null, { lifts: 1, trails: 0, snow: 0 }],
        [
          "winter-park",
          false,
          "winter-park: feed returned 0 lifts",
          { lifts: 0, trails: 0, snow: 0 },
        ],
      ]);
      for (const run of runs) expect(run.durationMs).toBeGreaterThanOrEqual(0);
    });

    it("serves the snapshots from GET /api/resorts/[slug]/status", async () => {
      const copper = await readStatus("copper-mountain");
      expect(copper).toMatchObject({
        resortSlug: "copper-mountain",
        coverage: "live",
        snow: { resortSlug: "copper-mountain", new24h: 12.7, baseDepth: 81 },
      });
      expect(copper.lifts.map((l) => [l.name, l.status])).toEqual([
        ["American Eagle", "open"],
        ["Super Bee", "open"],
      ]);
      expect(copper.trails).toEqual([
        expect.objectContaining({
          name: "Bouncer",
          status: "groomed",
          raw: "Groomed",
          zone: "East",
          difficulty: "green",
        }),
      ]);
      expect(copper.observedAt).not.toBeNull();
      expect(copper.fetchedAt).not.toBeNull();
      expect(copper.stale).toBe(false);

      expect(await readStatus("winter-park")).toMatchObject({
        coverage: "live",
        lifts: [],
        observedAt: null,
      });
      expect(await readStatus("steamboat")).toMatchObject({
        coverage: "none",
        lifts: [],
        stale: false,
      });
    });

    it("lists every adapter on /api/health with its last success and error", async () => {
      const report = (await (await health()).json()) as HealthReport;
      expect(report.ok).toBe(true);
      expect(report.adapters.map((a) => [a.slug, a.ok, a.error, a.lastSuccessAt === null])).toEqual(
        [
          ["copper-mountain", true, null, false],
          ["eldora", true, null, false],
          ["winter-park", false, "winter-park: feed returned 0 lifts", true],
        ],
      );
      expect(report.jobs.find((j) => j.job === "status")).toMatchObject({
        adapter: null,
        ok: true,
      });
    });

    it("skips adapters polled moments ago on the next tick", async () => {
      const res = await runStatusJob();
      expect(await res.json()).toMatchObject({ ok: true, counts: { adapters: 3, due: 0 } });
    });

    it("serves matched feature ids, and omits them when no geo build was loaded", async () => {
      expect((await readStatus("eldora")).lifts[0]).not.toHaveProperty("featureIds");

      const observedAt = new Date().toISOString();
      const rows = toSnapshotRows(
        {
          lifts: [
            {
              resortSlug: "eldora",
              sourceId: "corona",
              name: "Corona",
              status: "hold",
              observedAt,
            },
            { resortSlug: "eldora", sourceId: "ghost", name: "Ghost", status: "open", observedAt },
          ],
          trails: [],
        },
        {
          fetchedAt: new Date(),
          timezone: "America/Denver",
          matches: {
            lifts: [
              {
                sourceId: "corona",
                name: "Corona",
                method: "exact",
                featureId: "way/1",
                featureIds: ["way/1"],
              },
              { sourceId: "ghost", name: "Ghost", method: "none", featureId: null, featureIds: [] },
            ],
            trails: [],
          },
        },
      );
      await insertStatusSnapshots(getDb(), rows);

      const eldora = await readStatus("eldora");
      expect(eldora.lifts.map((l) => [l.name, l.status, l.featureId, l.featureIds])).toEqual([
        ["Corona", "hold", "way/1", ["way/1"]],
        ["Ghost", "open", undefined, []],
      ]);
    });
  },
);
