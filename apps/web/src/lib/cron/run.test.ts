import type { Database, NewAdapterRun } from "@firstchair/db";
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";

import { runCronJob } from "./run";

const recordAdapterRun = vi.hoisted(() =>
  vi.fn(async (_db: unknown, run: NewAdapterRun) => ({ id: 1, adapter: null, ...run })),
);
vi.mock("@firstchair/db", () => ({ recordAdapterRun }));

const db = {} as Database;

function clock(...isoTimes: string[]) {
  const times = isoTimes.map((iso) => new Date(iso));
  return () => times.shift() ?? new Date(0);
}

function loggedRuns(log: MockInstance<typeof console.log>) {
  return log.mock.calls.map(([line]) => JSON.parse(String(line)) as Record<string, unknown>);
}

describe("runCronJob", () => {
  let log: MockInstance<typeof console.log>;

  beforeEach(() => {
    recordAdapterRun.mockClear();
    vi.spyOn(console, "error").mockImplementation(() => {});
    log = vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("records a successful run with its counts and duration", async () => {
    const job = vi.fn(async () => ({ counts: { lifts: 3 } }));
    const now = clock("2026-12-01T10:00:00.000Z", "2026-12-01T10:00:00.250Z");

    const run = await runCronJob("status", job, db, now);

    expect(job).toHaveBeenCalledWith({
      db,
      job: "status",
      startedAt: new Date("2026-12-01T10:00:00.000Z"),
    });
    expect(recordAdapterRun).toHaveBeenCalledWith(db, {
      job: "status",
      startedAt: new Date("2026-12-01T10:00:00.000Z"),
      finishedAt: new Date("2026-12-01T10:00:00.250Z"),
      durationMs: 250,
      ok: true,
      error: null,
      counts: { lifts: 3 },
    });
    expect(run).toMatchObject({ ok: true, runId: 1, persisted: true });
  });

  it("defaults counts to {} when a job returns nothing", async () => {
    await runCronJob("noop", async () => {}, db);
    expect(recordAdapterRun.mock.calls[0]?.[1]).toMatchObject({ ok: true, counts: {} });
  });

  it("records a throwing job as failed instead of rethrowing", async () => {
    const run = await runCronJob(
      "weather",
      async () => {
        throw new Error("open-meteo 503");
      },
      db,
    );
    expect(run).toMatchObject({ job: "weather", ok: false, error: "open-meteo 503", counts: {} });
  });

  it("logs every run as one JSON line on stdout", async () => {
    await runCronJob("noop", async () => ({ counts: { n: 1 } }), db);
    expect(loggedRuns(log)).toEqual([
      expect.objectContaining({
        event: "cron_run",
        job: "noop",
        ok: true,
        persisted: true,
        runId: 1,
      }),
    ]);
  });

  describe("without a database", () => {
    it("still runs the job, passing db: null", async () => {
      const job = vi.fn(async () => ({ counts: { lifts: 2 } }));
      await runCronJob("status", job, null);
      expect(job).toHaveBeenCalledWith(expect.objectContaining({ db: null, job: "status" }));
    });

    it("skips the adapter_run write and logs the result instead", async () => {
      const now = clock("2026-12-01T10:00:00.000Z", "2026-12-01T10:00:00.040Z");
      const run = await runCronJob("status", async () => ({ counts: { lifts: 2 } }), null, now);

      expect(recordAdapterRun).not.toHaveBeenCalled();
      expect(run).toMatchObject({ ok: true, runId: null, persisted: false, counts: { lifts: 2 } });
      expect(loggedRuns(log)).toEqual([
        {
          event: "cron_run",
          job: "status",
          ok: true,
          startedAt: "2026-12-01T10:00:00.000Z",
          finishedAt: "2026-12-01T10:00:00.040Z",
          durationMs: 40,
          error: null,
          counts: { lifts: 2 },
          runId: null,
          persisted: false,
        },
      ]);
    });

    it("logs failures too", async () => {
      await runCronJob(
        "cams",
        async () => {
          throw new Error("blob quota");
        },
        null,
      );
      expect(loggedRuns(log)[0]).toMatchObject({ job: "cams", ok: false, error: "blob quota" });
    });
  });
});
