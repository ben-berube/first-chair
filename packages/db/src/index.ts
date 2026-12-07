export * from "./schema";
export {
  createDb,
  getDb,
  isDatabaseConfigured,
  DatabaseNotConfiguredError,
  type Database,
} from "./client";
export {
  camSnapshotsBefore,
  camSnapshotsBetween,
  camWritesSince,
  deleteCamSnapshots,
  insertCamSnapshot,
  latestCamSnapshots,
} from "./cams";
export { latestRunPerAdapter, latestRunPerJob, pingDatabase, recordAdapterRun } from "./runs";
export {
  insertStatusSnapshots,
  latestStatusSnapshots,
  type NewStatusSnapshots,
  type StatusSnapshots,
} from "./status";
export {
  activeWeatherAlerts,
  nwsHourlySeries,
  replaceWeatherAlerts,
  snotelObservations,
  upsertNwsHourly,
  upsertSnotelDaily,
  upsertWeatherHourly,
  weatherSeries,
} from "./weather";
