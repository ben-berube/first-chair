import { recordAdapterRun, type AdapterRun, type Database } from "@firstchair/db";

import type { CronJob } from "./types";

/**
 * Runs a job and records one `adapter_run` row with its duration and outcome. A job that throws is
 * recorded as failed rather than rethrown; only a failure to write the row itself escapes.
 */
export async function runCronJob(
  name: string,
  job: CronJob,
  db: Database,
  now: () => Date = () => new Date(),
): Promise<AdapterRun> {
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
  return recordAdapterRun(db, {
    job: name,
    startedAt,
    finishedAt,
    durationMs: finishedAt.getTime() - startedAt.getTime(),
    ok,
    error,
    counts,
  });
}
