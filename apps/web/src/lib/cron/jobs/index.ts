// Every function exported from this module is a cron job served at /api/cron/<export name>.
// To add one, write a `CronJob` in its own file and re-export it here.
export { cams } from "./cams";
export { noop } from "./noop";
export { prune } from "./prune";
export { snotel } from "./snotel";
export { status } from "./status";
export { weather } from "./weather";
