import type { AdapterRun } from "@firstchair/db";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getHealth } from "./health";

const db = vi.hoisted(() => ({
  configured: true,
  pingDatabase: vi.fn(async () => ({ latencyMs: 7 })),
  latestRunPerJob: vi.fn(async (): Promise<AdapterRun[]> => []),
}));

vi.mock("@firstchair/db", () => ({
  isDatabaseConfigured: () => db.configured,
  getDb: () => ({}),
  pingDatabase: db.pingDatabase,
  latestRunPerJob: db.latestRunPerJob,
}));

describe("getHealth", () => {
  beforeEach(() => {
    db.configured = true;
    db.pingDatabase.mockResolvedValue({ latencyMs: 7 });
    db.latestRunPerJob.mockResolvedValue([]);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("reports an unconfigured database without touching it", async () => {
    db.configured = false;
    const report = await getHealth();
    expect(report).toMatchObject({
      ok: false,
      database: { configured: false, ok: false, error: "DATABASE_URL is not set" },
      jobs: [],
    });
    expect(db.pingDatabase).not.toHaveBeenCalled();
  });

  it("reports connectivity failures", async () => {
    db.pingDatabase.mockRejectedValue(new Error("connect ECONNREFUSED"));
    const report = await getHealth();
    expect(report.ok).toBe(false);
    expect(report.database).toMatchObject({
      configured: true,
      ok: false,
      error: "connect ECONNREFUSED",
    });
  });

  it("returns the latest run per job with ISO timestamps", async () => {
    db.latestRunPerJob.mockResolvedValue([
      {
        id: 1,
        job: "noop",
        adapter: null,
        startedAt: new Date("2026-12-01T10:00:00Z"),
        finishedAt: new Date("2026-12-01T10:00:00.004Z"),
        durationMs: 4,
        ok: true,
        error: null,
        counts: {},
      },
    ]);
    const report = await getHealth();
    expect(report.ok).toBe(true);
    expect(report.database).toEqual({ configured: true, ok: true, latencyMs: 7, error: null });
    expect(report.jobs).toEqual([
      {
        job: "noop",
        adapter: null,
        ok: true,
        startedAt: "2026-12-01T10:00:00.000Z",
        finishedAt: "2026-12-01T10:00:00.004Z",
        durationMs: 4,
        error: null,
        counts: {},
      },
    ]);
  });
});
