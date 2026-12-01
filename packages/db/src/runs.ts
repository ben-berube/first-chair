import { asc, desc, sql } from "drizzle-orm";

import type { Database } from "./client";
import { adapterRun, type AdapterRun, type NewAdapterRun } from "./schema";

export async function recordAdapterRun(db: Database, run: NewAdapterRun): Promise<AdapterRun> {
  const [row] = await db.insert(adapterRun).values(run).returning();
  if (!row) throw new Error("adapter_run insert returned no row");
  return row;
}

/** The most recent `adapter_run` row for each job, ordered by job name. */
export async function latestRunPerJob(db: Database): Promise<AdapterRun[]> {
  return db
    .selectDistinctOn([adapterRun.job])
    .from(adapterRun)
    .orderBy(asc(adapterRun.job), desc(adapterRun.startedAt), desc(adapterRun.id));
}

export async function pingDatabase(db: Database): Promise<{ latencyMs: number }> {
  const started = performance.now();
  await db.execute(sql`select 1`);
  return { latencyMs: Math.round(performance.now() - started) };
}
