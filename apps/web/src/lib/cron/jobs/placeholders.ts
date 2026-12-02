import type { CronJob } from "../types";

// Targets of the schedules in vercel.json until the real ingestion jobs replace them.

/** Hourly Open-Meteo and NWS refresh (M3). */
export const weather: CronJob = async () => ({ counts: {} });

/** Webcam frame grabs into Vercel Blob (M4). */
export const cams: CronJob = async () => ({ counts: {} });
