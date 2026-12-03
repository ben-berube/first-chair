import type { CronJob } from "../types";

// Targets of the schedules in vercel.json until the real ingestion jobs replace them.

/** Webcam frame grabs into Vercel Blob (M4). */
export const cams: CronJob = async () => ({ counts: {} });
