import { ADAPTERS } from "@firstchair/adapters";
import type { AdapterRun } from "@firstchair/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import packageJson from "../../package.json";
import { GET } from "@/app/api/health/route";
import { getHealth, type HealthReport } from "./health";

const db = vi.hoisted(() => ({
  pingDatabase: vi.fn(async () => ({ latencyMs: 7 })),
  latestRunPerJob: vi.fn(async (): Promise<AdapterRun[]> => []),
  latestRunPerAdapter: vi.fn<
    (db: unknown, job: string, opts?: { okOnly?: boolean }) => Promise<AdapterRun[]>
  >(async () => []),
}));

vi.mock("@firstchair/db", () => ({
  isDatabaseConfigured: (env: Record<string, string | undefined> = process.env) =>
    Boolean(env.DATABASE_URL),
  getDb: () => ({}),
  pingDatabase: db.pingDatabase,
  latestRunPerJob: db.latestRunPerJob,
  latestRunPerAdapter: db.latestRunPerAdapter,
}));

const withDb = { DATABASE_URL: "postgres://example", CRON_SECRET: "s" };

describe("getHealth", () => {
  beforeEach(() => {
    db.pingDatabase.mockClear();
    db.pingDatabase.mockResolvedValue({ latencyMs: 7 });
    db.latestRunPerJob.mockResolvedValue([]);
    db.latestRunPerAdapter.mockReset().mockResolvedValue([]);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("reports the app version, commit, and environment", async () => {
    const report = await getHealth({
      VERCEL_GIT_COMMIT_SHA: "abcdef1234567890",
      VERCEL_ENV: "preview",
    });
    expect(report.version).toEqual({
      app: packageJson.version,
      commit: "abcdef1",
      environment: "preview",
    });
  });

  it("reports the cron route as reachable once CRON_SECRET is set", async () => {
    expect((await getHealth({ CRON_SECRET: "s" })).cron).toEqual({
      endpoint: "/api/cron/[job]",
      jobs: ["cams", "noop", "prune", "snotel", "status", "weather"],
      reachable: true,
      persistence: "logs",
    });
    expect((await getHealth({})).cron.reachable).toBe(false);
  });

  it("is healthy without a database and says it is not configured", async () => {
    const report = await getHealth({ CRON_SECRET: "s" });
    expect(report.ok).toBe(true);
    expect(report.database).toEqual({
      status: "not_configured",
      configured: false,
      ok: false,
      latencyMs: null,
      error: null,
    });
    expect(report.jobs).toEqual([]);
    expect(db.pingDatabase).not.toHaveBeenCalled();
  });

  it("switches cron persistence to the database once DATABASE_URL is set", async () => {
    const report = await getHealth(withDb);
    expect(report.cron.persistence).toBe("database");
    expect(report.database).toEqual({
      status: "connected",
      configured: true,
      ok: true,
      latencyMs: 7,
      error: null,
    });
  });

  it("is unhealthy when a configured database can't be reached", async () => {
    db.pingDatabase.mockRejectedValue(new Error("connect ECONNREFUSED"));
    const report = await getHealth(withDb);
    expect(report.ok).toBe(false);
    expect(report.database).toMatchObject({
      status: "unreachable",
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
    expect((await getHealth(withDb)).jobs).toEqual([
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

  describe("adapters", () => {
    const run = (
      adapter: string,
      iso: string,
      ok: boolean,
      error: string | null = null,
    ): AdapterRun => ({
      id: 1,
      job: "status",
      adapter,
      startedAt: new Date(iso),
      finishedAt: new Date(iso),
      durationMs: 120,
      ok,
      error,
      counts: ok ? { lifts: 20, trails: 140, snow: 1 } : { lifts: 0, trails: 0, snow: 0 },
    });

    it("lists registered adapters with no runs when there is no database", async () => {
      const report = await getHealth({}, ["winter-park", "copper-mountain"]);
      expect(report.adapters).toEqual([
        {
          slug: "copper-mountain",
          resort: "Copper Mountain",
          registered: true,
          lastRunAt: null,
          ok: null,
          error: null,
          durationMs: null,
          counts: {},
          lastSuccessAt: null,
        },
        expect.objectContaining({
          slug: "winter-park",
          resort: "Winter Park Resort",
          lastRunAt: null,
        }),
      ]);
    });

    it("reports each adapter's last run, error, and last success time", async () => {
      db.latestRunPerAdapter.mockImplementation(async (_db, _job, opts) =>
        opts?.okOnly
          ? [
              run("copper-mountain", "2026-12-01T16:50:00Z", true),
              run("winter-park", "2026-12-01T16:00:00Z", true),
            ]
          : [
              run("copper-mountain", "2026-12-01T16:50:00Z", true),
              run("retired-adapter", "2026-11-01T16:00:00Z", true),
              run("winter-park", "2026-12-01T16:50:00Z", false, "GET https://example.com -> 503"),
            ],
      );
      const report = await getHealth(withDb, ["copper-mountain", "winter-park", "eldora"]);
      expect(db.latestRunPerAdapter).toHaveBeenCalledWith({}, "status");
      expect(db.latestRunPerAdapter).toHaveBeenCalledWith({}, "status", { okOnly: true });
      expect(
        report.adapters.map((a) => [
          a.slug,
          a.registered,
          a.ok,
          a.error,
          a.lastRunAt,
          a.lastSuccessAt,
        ]),
      ).toEqual([
        [
          "copper-mountain",
          true,
          true,
          null,
          "2026-12-01T16:50:00.000Z",
          "2026-12-01T16:50:00.000Z",
        ],
        ["eldora", true, null, null, null, null],
        ["retired-adapter", false, true, null, "2026-11-01T16:00:00.000Z", null],
        [
          "winter-park",
          true,
          false,
          "GET https://example.com -> 503",
          "2026-12-01T16:50:00.000Z",
          "2026-12-01T16:00:00.000Z",
        ],
      ]);
      expect(report.adapters[0]?.counts).toEqual({ lifts: 20, trails: 140, snow: 1 });
    });

    it("defaults to the registered adapters", async () => {
      expect((await getHealth({})).adapters.map((a) => a.slug)).toEqual(
        ADAPTERS.map((a) => a.slug).sort(),
      );
    });
  });

  describe("GET /api/health", () => {
    it("returns 200 without a database", async () => {
      vi.stubEnv("DATABASE_URL", "");
      vi.stubEnv("CRON_SECRET", "s");
      const res = await GET();
      expect(res.status).toBe(200);
      const body = (await res.json()) as HealthReport;
      expect(body.database.status).toBe("not_configured");
      expect(body.cron.reachable).toBe(true);
    });

    it("returns 503 when the configured database is unreachable", async () => {
      vi.stubEnv("DATABASE_URL", "postgres://example");
      db.pingDatabase.mockRejectedValue(new Error("timeout"));
      expect((await GET()).status).toBe(503);
    });
  });
});
