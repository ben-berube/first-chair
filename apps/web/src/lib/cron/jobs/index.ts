// Every function exported from this module is a cron job served at /api/cron/<export name>.
// To add one, write a `CronJob` in its own file and re-export it here.
export { noop } from "./noop";
export { cams, weather } from "./placeholders";
export { status } from "./status";
