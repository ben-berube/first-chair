import { getDb, isDatabaseConfigured, latestRunPerJob, pingDatabase } from "@firstchair/db";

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

export type HealthReport = {
  ok: boolean;
  checkedAt: string;
  database: { configured: boolean; ok: boolean; latencyMs: number | null; error: string | null };
  jobs: JobHealth[];
};

export async function getHealth(): Promise<HealthReport> {
  const checkedAt = new Date().toISOString();

  if (!isDatabaseConfigured()) {
    return {
      ok: false,
      checkedAt,
      database: { configured: false, ok: false, latencyMs: null, error: "DATABASE_URL is not set" },
      jobs: [],
    };
  }

  try {
    const db = getDb();
    const { latencyMs } = await pingDatabase(db);
    const runs = await latestRunPerJob(db);
    return {
      ok: true,
      checkedAt,
      database: { configured: true, ok: true, latencyMs, error: null },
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
      ok: false,
      checkedAt,
      database: {
        configured: true,
        ok: false,
        latencyMs: null,
        error: err instanceof Error ? err.message : String(err),
      },
      jobs: [],
    };
  }
}
