import { ADAPTERS } from "@firstchair/adapters";
import {
  getDb,
  isDatabaseConfigured,
  latestRunPerAdapter,
  latestRunPerJob,
  pingDatabase,
  type AdapterRun,
} from "@firstchair/db";
import { getResort } from "@firstchair/resorts";

import packageJson from "../../package.json";
import { cronJobs } from "./cron/registry";

/** The cron job whose `adapter_run` rows carry one resort adapter each. */
const STATUS_JOB = "status";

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

export type AdapterHealth = {
  slug: string;
  resort: string | null;
  /** Registered now. False for an adapter that has runs on record but was since removed. */
  registered: boolean;
  lastRunAt: string | null;
  ok: boolean | null;
  error: string | null;
  durationMs: number | null;
  counts: Record<string, number>;
  lastSuccessAt: string | null;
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
  /** Every registered status adapter with its latest run and latest success. Runs are null without a database. */
  adapters: AdapterHealth[];
};

function adapterHealth(
  slugs: readonly string[],
  latest: readonly AdapterRun[] = [],
  successes: readonly AdapterRun[] = [],
): AdapterHealth[] {
  const registered = new Set(slugs);
  const lastRun = new Map(latest.map((run) => [run.adapter, run]));
  const lastSuccess = new Map(successes.map((run) => [run.adapter, run]));
  const all = [
    ...new Set([...slugs, ...latest.flatMap((run) => (run.adapter ? [run.adapter] : []))]),
  ];
  return all.sort().map((slug) => {
    const run = lastRun.get(slug);
    return {
      slug,
      resort: getResort(slug)?.name ?? null,
      registered: registered.has(slug),
      lastRunAt: run?.startedAt.toISOString() ?? null,
      ok: run?.ok ?? null,
      error: run?.error ?? null,
      durationMs: run?.durationMs ?? null,
      counts: run?.counts ?? {},
      lastSuccessAt: lastSuccess.get(slug)?.startedAt.toISOString() ?? null,
    };
  });
}

export async function getHealth(
  env: Readonly<Record<string, string | undefined>> = process.env,
  adapterSlugs: readonly string[] = ADAPTERS.map((adapter) => adapter.slug),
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
      adapters: adapterHealth(adapterSlugs),
    };
  }

  try {
    const db = getDb();
    const { latencyMs } = await pingDatabase(db);
    const [runs, adapterRuns, adapterSuccesses] = await Promise.all([
      latestRunPerJob(db),
      latestRunPerAdapter(db, STATUS_JOB),
      latestRunPerAdapter(db, STATUS_JOB, { okOnly: true }),
    ]);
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
      adapters: adapterHealth(adapterSlugs, adapterRuns, adapterSuccesses),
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
      adapters: adapterHealth(adapterSlugs),
    };
  }
}
