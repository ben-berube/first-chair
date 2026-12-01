import * as jobs from "./jobs";
import type { CronJob } from "./types";

export const cronJobs: Readonly<Record<string, CronJob>> = jobs;

export function getCronJob(name: string): CronJob | undefined {
  return Object.hasOwn(cronJobs, name) ? cronJobs[name] : undefined;
}
