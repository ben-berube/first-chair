import { recordAdapterRun, type Database } from "@firstchair/db";

import type { CronJob } from "./types";

export type CronRun = {
  job: string;
  ok: boolean;
  startedAt: Date;
  finishedAt: Date;
  durationMs: number;
  error: string | null;
  counts: Record<string, number>;
  /** The `adapter_run` id, or null when no database is configured and the run was only logged. */
  runId: number | null;
  persisted: boolean;
};

/**
 * Runs a job and records its duration and outcome: one `adapter_run` row when a database is
 * available, and always one JSON line on stdout so the run shows up in Vercel's function logs.
 * A job that throws is recorded as failed rather than rethrown; only a failure to write the row
 * itself escapes.
 */
export async function runCronJob(
  name: string,
  job: CronJob,
  db: Database | null,
  now: () => Date = () => new Date(),
): Promise<CronRun> {
  const startedAt = now();
  let ok = true;
  let error: string | null = null;
  let counts: Record<string, number> = {};

  try {
    const result = await job({ db, job: name, startedAt });
    counts = result?.counts ?? {};
  } catch (err) {
    ok = false;
    error = err instanceof Error ? err.message : String(err);
    console.error(`[cron:${name}] failed`, err);
  }

  const finishedAt = now();
  const outcome = {
    job: name,
    startedAt,
    finishedAt,
    durationMs: finishedAt.getTime() - startedAt.getTime(),
    ok,
    error,
    counts,
  };

  const row = db ? await recordAdapterRun(db, outcome) : null;
  const run: CronRun = { ...outcome, runId: row?.id ?? null, persisted: row !== null };
  console.log(JSON.stringify({ event: "cron_run", ...run }));
  return run;
}
