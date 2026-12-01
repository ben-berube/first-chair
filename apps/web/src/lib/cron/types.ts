import type { Database } from "@firstchair/db";

export type CronJobContext = {
  /** Null until DATABASE_URL is set. Jobs that persist data must handle running without it. */
  db: Database | null;
  /** The job's own name, as it appears in `/api/cron/<name>` and `adapter_run.job`. */
  job: string;
  startedAt: Date;
};

export type CronJobResult = {
  /** Stored on the job's `adapter_run` row, for example `{ lifts: 24, trails: 140 }`. */
  counts?: Record<string, number>;
};

export type CronJob = (ctx: CronJobContext) => Promise<CronJobResult | void>;
