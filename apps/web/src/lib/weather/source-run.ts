import { recordAdapterRun, type Database } from "@firstchair/db";

/** One upstream source's share of a weather job run, stored as an `adapter_run` row with `adapter` set to the source. */
export type SourceRun = {
  adapter: string;
  startedAt: Date;
  finishedAt: Date;
  ok: boolean;
  error: string | null;
  counts: Record<string, number>;
};

const MAX_ERROR_LENGTH = 1000;

/**
 * How many resorts or stations failed, and one error line naming them. Resorts that failed the same
 * way, as a whole Open-Meteo batch does, share one entry.
 */
export function summarizeFailures(outcomes: readonly { slug: string; error: string | null }[]): {
  failed: number;
  error: string | null;
} {
  const failures = outcomes.filter((o) => o.error !== null);
  if (failures.length === 0) return { failed: 0, error: null };
  const byError = new Map<string, string[]>();
  for (const f of failures) byError.set(f.error!, [...(byError.get(f.error!) ?? []), f.slug]);
  const detail = [...byError]
    .map(([message, slugs]) => `${slugs.join(", ")}: ${message}`)
    .join("; ");
  const error = `${failures.length}/${outcomes.length} failed: ${detail}`;
  return {
    failed: failures.length,
    error: error.length > MAX_ERROR_LENGTH ? `${error.slice(0, MAX_ERROR_LENGTH - 1)}…` : error,
  };
}

/** Writes the row when there is a database and always logs one JSON line, like the status job's adapter rows. */
export async function recordSourceRun(
  db: Database | null,
  job: string,
  run: SourceRun,
): Promise<void> {
  const row = {
    job,
    ...run,
    durationMs: run.finishedAt.getTime() - run.startedAt.getTime(),
  };
  let runId: number | null = null;
  if (db) {
    try {
      runId = (await recordAdapterRun(db, row)).id;
    } catch (err) {
      console.error(`[cron:${job}] adapter_run write failed for ${run.adapter}`, err);
    }
  }
  console.log(JSON.stringify({ event: "adapter_run", ...row, runId, persisted: runId !== null }));
}
