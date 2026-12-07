import { and, asc, desc, eq, gte, inArray, isNotNull, lt, lte, sql } from "drizzle-orm";

import type { Database } from "./client";
import { adapterRun, camSnapshot, type CamSnapshot, type NewCamSnapshot } from "./schema";

/** Inserts a frame unless the camera already has one at that instant; returns the row, or null on a duplicate. */
export async function insertCamSnapshot(
  db: Database,
  row: NewCamSnapshot,
): Promise<CamSnapshot | null> {
  const [stored] = await db.insert(camSnapshot).values(row).onConflictDoNothing().returning();
  return stored ?? null;
}

/** The newest archived frame of each camera in `cameraIds`, keyed by camera id. */
export async function latestCamSnapshots(
  db: Database,
  cameraIds: readonly string[],
): Promise<Map<string, CamSnapshot>> {
  if (cameraIds.length === 0) return new Map();
  const rows = await db
    .selectDistinctOn([camSnapshot.cameraId])
    .from(camSnapshot)
    .where(inArray(camSnapshot.cameraId, [...cameraIds]))
    .orderBy(asc(camSnapshot.cameraId), desc(camSnapshot.capturedAt));
  return new Map(rows.map((row) => [row.cameraId, row]));
}

/** A camera's frames captured in `[from, to]`, oldest first. */
export async function camSnapshotsBetween(
  db: Database,
  cameraId: string,
  from: Date,
  to: Date,
): Promise<CamSnapshot[]> {
  return db
    .select()
    .from(camSnapshot)
    .where(
      and(
        eq(camSnapshot.cameraId, cameraId),
        gte(camSnapshot.capturedAt, from),
        lte(camSnapshot.capturedAt, to),
      ),
    )
    .orderBy(asc(camSnapshot.capturedAt));
}

/** Up to `limit` frames captured before `cutoff`, oldest first, for the prune job. */
export async function camSnapshotsBefore(
  db: Database,
  cutoff: Date,
  limit: number,
): Promise<Pick<CamSnapshot, "id" | "blobUrl">[]> {
  return db
    .select({ id: camSnapshot.id, blobUrl: camSnapshot.blobUrl })
    .from(camSnapshot)
    .where(lt(camSnapshot.capturedAt, cutoff))
    .orderBy(asc(camSnapshot.capturedAt))
    .limit(limit);
}

export async function deleteCamSnapshots(db: Database, ids: readonly number[]): Promise<number> {
  if (ids.length === 0) return 0;
  const deleted = await db
    .delete(camSnapshot)
    .where(inArray(camSnapshot.id, [...ids]))
    .returning({ id: camSnapshot.id });
  return deleted.length;
}

/**
 * Frames written to Blob since `since` by the per-camera runs of `jobs`, from each run's `counts.stored`. Read from
 * `adapter_run` rather than `cam_snapshot` because pruned frames still used up their upload.
 */
export async function camWritesSince(
  db: Database,
  jobs: readonly string[],
  since: Date,
): Promise<number> {
  const [row] = await db
    .select({
      stored: sql<number>`coalesce(sum((${adapterRun.counts} ->> 'stored')::int), 0)::int`,
    })
    .from(adapterRun)
    .where(
      and(
        inArray(adapterRun.job, [...jobs]),
        isNotNull(adapterRun.adapter),
        gte(adapterRun.startedAt, since),
      ),
    );
  return row?.stored ?? 0;
}
