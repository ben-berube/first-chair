import { camSnapshotsBefore, deleteCamSnapshots } from "@firstchair/db";

import { ARCHIVE_RETENTION_MS } from "@/lib/cameras/archive";
import {
  FRAME_STORE_MISSING,
  frameStoreFromEnv,
  type FrameStore,
} from "@/lib/cameras/frame-store";
import type { CronJob } from "../types";

export type PruneJobOptions = {
  store?: () => FrameStore | null;
  now?: () => Date;
  batchSize?: number;
  maxBatches?: number;
};

/**
 * Deletes archived webcam frames older than the 14-day retention, the blob first and then its row, so a failed
 * delete leaves the row for the next run to retry. Blob deletes are free operations.
 */
export function createPruneJob(options: PruneJobOptions = {}): CronJob {
  return async ({ db, startedAt }) => {
    const counts = { camSnapshots: 0, batches: 0 };
    if (!db) return { counts };
    const cutoff = new Date((options.now?.() ?? startedAt).getTime() - ARCHIVE_RETENTION_MS);
    const batchSize = options.batchSize ?? 500;
    let store: FrameStore | null | undefined;
    for (let i = 0; i < (options.maxBatches ?? 20); i++) {
      const rows = await camSnapshotsBefore(db, cutoff, batchSize);
      if (rows.length === 0) break;
      store ??= (options.store ?? frameStoreFromEnv)();
      if (!store) throw new Error(FRAME_STORE_MISSING);
      await store.del(rows.map((r) => r.blobUrl));
      counts.camSnapshots += await deleteCamSnapshots(
        db,
        rows.map((r) => r.id),
      );
      counts.batches += 1;
      if (rows.length < batchSize) break;
    }
    return { counts };
  };
}

/** Daily: drops webcam frames past the archive's 14-day retention. */
export const prune = createPruneJob();
