import { and, asc, desc, eq, inArray, max } from "drizzle-orm";

import type { Database } from "./client";
import {
  liftStatusSnapshot,
  snowReportSnapshot,
  trailStatusSnapshot,
  type LiftStatusSnapshot,
  type NewLiftStatusSnapshot,
  type NewSnowReportSnapshot,
  type NewTrailStatusSnapshot,
  type SnowReportSnapshot,
  type TrailStatusSnapshot,
} from "./schema";

export type NewStatusSnapshots = {
  lifts: NewLiftStatusSnapshot[];
  trails: NewTrailStatusSnapshot[];
  snow: NewSnowReportSnapshot | null;
};

export type StatusSnapshots = {
  lifts: LiftStatusSnapshot[];
  trails: TrailStatusSnapshot[];
  snow: SnowReportSnapshot | null;
};

/** Appends one adapter fetch in a single transaction, so a reader never sees half a batch. */
export async function insertStatusSnapshots(
  db: Database,
  batch: NewStatusSnapshots,
): Promise<{ lifts: number; trails: number; snow: number }> {
  return db.transaction(async (tx) => {
    if (batch.lifts.length) await tx.insert(liftStatusSnapshot).values(batch.lifts);
    if (batch.trails.length) await tx.insert(trailStatusSnapshot).values(batch.trails);
    if (batch.snow) await tx.insert(snowReportSnapshot).values(batch.snow);
    return { lifts: batch.lifts.length, trails: batch.trails.length, snow: batch.snow ? 1 : 0 };
  });
}

/**
 * The most recent fetch for a resort: every lift and trail row written by the newest batch, in feed
 * order, and the newest snow report. Rows from one fetch share `fetched_at`, so a lift the resort
 * dropped from its feed disappears instead of lingering with an old status.
 */
export async function latestStatusSnapshots(
  db: Database,
  resortSlug: string,
): Promise<StatusSnapshots> {
  const newestLiftFetch = db
    .select({ at: max(liftStatusSnapshot.fetchedAt) })
    .from(liftStatusSnapshot)
    .where(eq(liftStatusSnapshot.resortSlug, resortSlug));
  const newestTrailFetch = db
    .select({ at: max(trailStatusSnapshot.fetchedAt) })
    .from(trailStatusSnapshot)
    .where(eq(trailStatusSnapshot.resortSlug, resortSlug));

  const [lifts, trails, snow] = await Promise.all([
    db
      .select()
      .from(liftStatusSnapshot)
      .where(
        and(
          eq(liftStatusSnapshot.resortSlug, resortSlug),
          inArray(liftStatusSnapshot.fetchedAt, newestLiftFetch),
        ),
      )
      .orderBy(asc(liftStatusSnapshot.id)),
    db
      .select()
      .from(trailStatusSnapshot)
      .where(
        and(
          eq(trailStatusSnapshot.resortSlug, resortSlug),
          inArray(trailStatusSnapshot.fetchedAt, newestTrailFetch),
        ),
      )
      .orderBy(asc(trailStatusSnapshot.id)),
    db
      .select()
      .from(snowReportSnapshot)
      .where(eq(snowReportSnapshot.resortSlug, resortSlug))
      .orderBy(desc(snowReportSnapshot.fetchedAt), desc(snowReportSnapshot.id))
      .limit(1),
  ]);

  return { lifts, trails, snow: snow[0] ?? null };
}
