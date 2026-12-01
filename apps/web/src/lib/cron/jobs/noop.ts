import type { CronJob } from "../types";

/** Does nothing. Hitting it proves the cron route, the secret, and the `adapter_run` write work end to end. */
export const noop: CronJob = async () => ({ counts: {} });
