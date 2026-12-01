import { getDb, isDatabaseConfigured, latestRunPerJob, pingDatabase } from "@firstchair/db";

import packageJson from "../../package.json";
import { cronJobs } from "./cron/registry";

export type JobHealth = {
  job: string;
  adapter: string | null;
  ok: boolean;
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  error: string | null;
  counts: Record<string, number>;
};

export type DatabaseStatus = "connected" | "not_configured" | "unreachable";

export type HealthReport = {
  /** False only when a configured database can't be reached. Running without one is healthy. */
  ok: boolean;
  checkedAt: string;
  version: { app: string; commit: string | null; environment: string };
  cron: {
    endpoint: string;
    jobs: string[];
    /** CRON_SECRET is set, so scheduled requests can authenticate against the deployed route. */
    reachable: boolean;
    /** Where run results go: `adapter_run` rows, or JSON lines in the function logs. */
    persistence: "database" | "logs";
  };
  database: {
    status: DatabaseStatus;
    configured: boolean;
    ok: boolean;
    latencyMs: number | null;
    error: string | null;
  };
  /** Latest `adapter_run` per job. Always empty without a database. */
  jobs: JobHealth[];
};

export async function getHealth(
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<HealthReport> {
  const configured = isDatabaseConfigured(env);
  const base = {
    checkedAt: new Date().toISOString(),
    version: {
      app: packageJson.version,
      commit: env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || null,
      environment: env.VERCEL_ENV || env.NODE_ENV || "development",
    },
    cron: {
      endpoint: "/api/cron/[job]",
      jobs: Object.keys(cronJobs).sort(),
      reachable: Boolean(env.CRON_SECRET),
      persistence: configured ? ("database" as const) : ("logs" as const),
    },
  };

  if (!configured) {
    return {
      ...base,
      ok: true,
      database: {
        status: "not_configured",
        configured: false,
        ok: false,
        latencyMs: null,
        error: null,
      },
      jobs: [],
    };
  }

  try {
    const db = getDb();
    const { latencyMs } = await pingDatabase(db);
    const runs = await latestRunPerJob(db);
    return {
      ...base,
      ok: true,
      database: { status: "connected", configured: true, ok: true, latencyMs, error: null },
      jobs: runs.map((run) => ({
        job: run.job,
        adapter: run.adapter,
        ok: run.ok,
        startedAt: run.startedAt.toISOString(),
        finishedAt: run.finishedAt.toISOString(),
        durationMs: run.durationMs,
        error: run.error,
        counts: run.counts,
      })),
    };
  } catch (err) {
    console.error("[health] database check failed", err);
    return {
      ...base,
      ok: false,
      database: {
        status: "unreachable",
        configured: true,
        ok: false,
        latencyMs: null,
        error: err instanceof Error ? err.message : String(err),
      },
      jobs: [],
    };
  }
}
