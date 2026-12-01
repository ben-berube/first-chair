import type { Database, NewAdapterRun } from "@firstchair/db";
import { beforeEach, describe, expect, it, vi } from "vitest";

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

describe("runCronJob", () => {
  beforeEach(() => {
    recordAdapterRun.mockClear();
    vi.spyOn(console, "error").mockImplementation(() => {});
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
    expect(run.ok).toBe(true);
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
});
