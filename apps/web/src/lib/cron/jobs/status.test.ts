import { defineAdapter, type ResortAdapter } from "@firstchair/adapters";
import type { AdapterRun, Database, NewAdapterRun, NewStatusSnapshots } from "@firstchair/db";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { runCronJob } from "../run";
import { createStatusJob } from "./status";

const db = vi.hoisted(() => ({
  runs: [] as AdapterRun[],
  latestRunPerAdapter: vi.fn(),
  insertStatusSnapshots: vi.fn(),
  recordAdapterRun: vi.fn(),
}));

vi.mock("@firstchair/db", () => ({
  latestRunPerAdapter: db.latestRunPerAdapter,
  insertStatusSnapshots: db.insertStatusSnapshots,
  recordAdapterRun: db.recordAdapterRun,
}));

const database = {} as Database;
// 10:00 in Denver, inside operating hours.
const startedAt = new Date("2026-12-01T17:00:00.000Z");

const lift = (sourceId: string) => ({ sourceId, name: sourceId, status: "open" as const });

const working = (slug: string, lifts = ["a", "b"]): ResortAdapter =>
  defineAdapter({
    slug,
    fetchStatus: () => ({ lifts: lifts.map(lift), trails: [], snow: { new24h: 5 } }),
  });

const throwing = (slug: string): ResortAdapter =>
  defineAdapter({
    slug,
    fetchStatus: () => {
      throw new Error("resort changed its markup");
    },
  });

const http = {
  fetchJson: vi.fn(async () => {
    throw new Error("network is off in tests");
  }),
  fetchHtml: vi.fn(async () => {
    throw new Error("network is off in tests");
  }),
};

function priorRun(adapter: string, minutesAgo: number): AdapterRun {
  const at = new Date(startedAt.getTime() - minutesAgo * 60_000);
  return {
    id: 1,
    job: "status",
    adapter,
    startedAt: at,
    finishedAt: at,
    durationMs: 1,
    ok: true,
    error: null,
    counts: {},
  };
}

const adapterRows = () =>
  db.recordAdapterRun.mock.calls
    .map(([, run]) => run as NewAdapterRun)
    .filter((run) => run.adapter !== null && run.adapter !== undefined);

describe("status cron job", () => {
  let log: MockInstance<typeof console.log>;

  beforeEach(() => {
    db.runs = [];
    db.latestRunPerAdapter.mockReset().mockImplementation(async () => db.runs);
    db.insertStatusSnapshots
      .mockReset()
      .mockImplementation(async (_db, batch: NewStatusSnapshots) => ({
        lifts: batch.lifts.length,
        trails: batch.trails.length,
        snow: batch.snow ? 1 : 0,
      }));
    let id = 100;
    db.recordAdapterRun
      .mockReset()
      .mockImplementation(async (_db, run: NewAdapterRun) => ({ id: id++, ...run }));
    log = vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("writes snapshots for the others and records the failure when one adapter throws", async () => {
    const job = createStatusJob({
      adapters: [working("copper-mountain"), throwing("winter-park"), working("eldora", ["x"])],
      http,
      now: () => startedAt,
    });

    const run = await runCronJob("status", job, database, () => startedAt);

    expect(run).toMatchObject({
      ok: true,
      counts: { adapters: 3, due: 3, ok: 2, failed: 1, lifts: 3, trails: 0, snow: 2 },
    });
    const written = db.insertStatusSnapshots.mock.calls.map(
      ([, batch]) => batch as NewStatusSnapshots,
    );
    expect(written.map((b) => [b.lifts[0]?.resortSlug, b.lifts.length])).toEqual([
      ["copper-mountain", 2],
      ["eldora", 1],
    ]);
    expect(adapterRows().map((r) => [r.adapter, r.ok, r.error, r.counts])).toEqual([
      ["copper-mountain", true, null, { lifts: 2, trails: 0, snow: 1 }],
      ["winter-park", false, "resort changed its markup", { lifts: 0, trails: 0, snow: 0 }],
      ["eldora", true, null, { lifts: 1, trails: 0, snow: 1 }],
    ]);
    // The job-level row comes last, after every adapter row.
    expect(db.recordAdapterRun.mock.calls.at(-1)?.[1]).toMatchObject({ job: "status", ok: true });
    expect(db.recordAdapterRun.mock.calls.at(-1)?.[1]).not.toHaveProperty("adapter");
  });

  it("stamps each batch with one fetchedAt and the stale flag", async () => {
    const old = defineAdapter({
      slug: "steamboat",
      fetchStatus: () => ({ observedAt: "2026-12-01T15:00:00Z", lifts: [lift("a")], trails: [] }),
    });
    await createStatusJob({ adapters: [old, working("eldora")], http, now: () => startedAt })({
      db: database,
      job: "status",
      startedAt,
    });

    const [stale, fresh] = db.insertStatusSnapshots.mock.calls.map(
      ([, batch]) => batch as NewStatusSnapshots,
    );
    expect(stale?.lifts[0]).toMatchObject({ resortSlug: "steamboat", stale: true });
    expect(
      fresh?.lifts.every((l) => l.stale === false && l.fetchedAt === fresh.lifts[0]?.fetchedAt),
    ).toBe(true);
    expect(fresh?.snow).toMatchObject({ new24hCm: 5, stale: false });
  });

  it("skips adapters polled within the interval: 10 minutes by day, an hour at night", async () => {
    db.runs = [priorRun("copper-mountain", 5), priorRun("eldora", 12)];
    const job = createStatusJob({
      adapters: [working("copper-mountain"), working("eldora"), working("steamboat")],
      http,
      now: () => startedAt,
    });

    const day = await job({ db: database, job: "status", startedAt });
    expect(day).toMatchObject({ counts: { adapters: 3, due: 2, ok: 2 } });
    expect(adapterRows().map((r) => r.adapter)).toEqual(["eldora", "steamboat"]);
    expect(db.latestRunPerAdapter).toHaveBeenCalledWith(database, "status");

    db.recordAdapterRun.mockClear();
    const night = new Date("2026-12-02T08:00:00.000Z"); // 01:00 Denver
    db.runs = [priorRun("copper-mountain", 0), priorRun("eldora", 0)].map((r) => ({
      ...r,
      startedAt: new Date(night.getTime() - 20 * 60_000),
    }));
    await job({ db: database, job: "status", startedAt: night });
    expect(adapterRows().map((r) => r.adapter)).toEqual(["steamboat"]);
  });

  it("records a failed snapshot write as that adapter's failure without failing the batch", async () => {
    db.insertStatusSnapshots.mockImplementationOnce(async () => {
      throw new Error("deadlock detected");
    });
    const result = await createStatusJob({
      adapters: [working("copper-mountain"), working("eldora")],
      http,
      now: () => startedAt,
    })({
      db: database,
      job: "status",
      startedAt,
    });
    expect(result).toMatchObject({ counts: { ok: 1, failed: 1 } });
    expect(adapterRows()[0]).toMatchObject({
      adapter: "copper-mountain",
      ok: false,
      error: "snapshot write failed: deadlock detected",
    });
  });

  it("stores matched OpenSkiData feature ids on the snapshot rows", async () => {
    const features = vi.fn(
      () => async (slug: string) =>
        slug === "eldora"
          ? null
          : { lifts: [{ id: "way/1", name: "a", status: "operating" }], trails: [] },
    );
    await createStatusJob({
      adapters: [working("copper-mountain"), working("eldora")],
      http,
      now: () => startedAt,
      features,
    })({ db: database, job: "status", startedAt });

    expect(features).toHaveBeenCalledTimes(1);
    const [copper, eldora] = db.insertStatusSnapshots.mock.calls.map(
      ([, batch]) => batch as NewStatusSnapshots,
    );
    expect(copper?.lifts.map((l) => [l.sourceId, l.featureId, l.featureIds])).toEqual([
      ["a", "way/1", ["way/1"]],
      ["b", null, []],
    ]);
    expect(eldora?.lifts.every((l) => l.featureId === null && l.featureIds === null)).toBe(true);
  });

  it("still writes snapshots when feature matching fails", async () => {
    const result = await createStatusJob({
      adapters: [working("copper-mountain")],
      http,
      now: () => startedAt,
      features: () => async () => {
        throw new Error("blob store is down");
      },
    })({ db: database, job: "status", startedAt });

    expect(result).toMatchObject({ counts: { ok: 1, failed: 0 } });
    const [batch] = db.insertStatusSnapshots.mock.calls.map(([, b]) => b as NewStatusSnapshots);
    expect(batch?.lifts.map((l) => l.featureId)).toEqual([null, null]);
  });

  it("records adapters for unknown resorts as failures", async () => {
    await createStatusJob({ adapters: [working("not-a-resort")], http, now: () => startedAt })({
      db: database,
      job: "status",
      startedAt,
    });
    expect(adapterRows()[0]).toMatchObject({
      adapter: "not-a-resort",
      ok: false,
      error: "not-a-resort is not in the resort registry",
    });
  });

  it("passes the shared HTTP client to source adapters", async () => {
    const jsonAdapter = defineAdapter({
      slug: "copper-mountain",
      source: { url: "https://example.com/copper.json", format: "json" },
      parse: () => ({ lifts: [], trails: [] }),
    });
    await createStatusJob({ adapters: [jsonAdapter], http, now: () => startedAt })({
      db: database,
      job: "status",
      startedAt,
    });
    expect(http.fetchJson).toHaveBeenCalledWith(
      "https://example.com/copper.json",
      expect.anything(),
    );
    expect(adapterRows()[0]).toMatchObject({ ok: false, error: "network is off in tests" });
  });

  describe("without a database", () => {
    it("runs every adapter, writes nothing, and logs one adapter_run line each", async () => {
      const result = await createStatusJob({
        adapters: [working("copper-mountain"), throwing("winter-park")],
        http,
        now: () => startedAt,
      })({
        db: null,
        job: "status",
        startedAt,
      });
      expect(result).toMatchObject({ counts: { due: 2, ok: 1, failed: 1 } });
      expect(db.latestRunPerAdapter).not.toHaveBeenCalled();
      expect(db.insertStatusSnapshots).not.toHaveBeenCalled();
      expect(db.recordAdapterRun).not.toHaveBeenCalled();
      const lines = log.mock.calls.map(([line]) => JSON.parse(String(line)));
      expect(lines).toEqual([
        expect.objectContaining({
          event: "adapter_run",
          adapter: "copper-mountain",
          ok: true,
          persisted: false,
        }),
        expect.objectContaining({
          event: "adapter_run",
          adapter: "winter-park",
          ok: false,
          error: "resort changed its markup",
          persisted: false,
        }),
      ]);
    });
  });

  it("does nothing, successfully, with no adapters registered", async () => {
    await expect(
      createStatusJob({ adapters: [], http, now: () => startedAt })({
        db: database,
        job: "status",
        startedAt,
      }),
    ).resolves.toEqual({
      counts: { adapters: 0, due: 0, ok: 0, failed: 0, lifts: 0, trails: 0, snow: 0 },
    });
  });
});
