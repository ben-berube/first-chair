import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const liftStatus = pgEnum("lift_status", ["open", "closed", "hold", "scheduled", "unknown"]);

export const trailStatus = pgEnum("trail_status", ["open", "closed", "groomed", "unknown"]);

export const trailDifficulty = pgEnum("trail_difficulty", [
  "green",
  "blue",
  "black",
  "double-black",
  "terrain-park",
]);

export const weatherPoint = pgEnum("weather_point", ["base", "mid", "summit"]);

const id = () => bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity();

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/** When the resort says the value was true, when we fetched it, and whether it was already old. */
const observation = () => ({
  observedAt: timestamptz("observed_at").notNull(),
  fetchedAt: timestamptz("fetched_at").notNull().defaultNow(),
  stale: boolean("stale").notNull().default(false),
});

export const liftStatusSnapshot = pgTable(
  "lift_status_snapshot",
  {
    id: id(),
    resortSlug: text("resort_slug").notNull(),
    sourceId: text("source_id").notNull(),
    name: text("name").notNull(),
    status: liftStatus("status").notNull(),
    raw: text("raw"),
    zone: text("zone"),
    waitMinutes: integer("wait_minutes"),
    hours: text("hours"),
    /** Matched OpenSkiData feature (`way/123`); null when the name matched nothing or no geo build was loaded. */
    featureId: text("feature_id"),
    /** Every feature the item covers, since one trail is often several mapped segments. Null when no geo build was loaded. */
    featureIds: text("feature_ids").array(),
    ...observation(),
  },
  (t) => [
    index("lift_status_snapshot_resort_observed_idx").on(t.resortSlug, t.observedAt),
    index("lift_status_snapshot_resort_fetched_idx").on(t.resortSlug, t.fetchedAt),
  ],
);

export const trailStatusSnapshot = pgTable(
  "trail_status_snapshot",
  {
    id: id(),
    resortSlug: text("resort_slug").notNull(),
    sourceId: text("source_id").notNull(),
    name: text("name").notNull(),
    status: trailStatus("status").notNull(),
    raw: text("raw"),
    zone: text("zone"),
    difficulty: trailDifficulty("difficulty"),
    groomed: boolean("groomed"),
    /** Matched OpenSkiData feature (`way/123`); null when the name matched nothing or no geo build was loaded. */
    featureId: text("feature_id"),
    /** Every feature the item covers, since one trail is often several mapped segments. Null when no geo build was loaded. */
    featureIds: text("feature_ids").array(),
    ...observation(),
  },
  (t) => [
    index("trail_status_snapshot_resort_observed_idx").on(t.resortSlug, t.observedAt),
    index("trail_status_snapshot_resort_fetched_idx").on(t.resortSlug, t.fetchedAt),
  ],
);

/** Depths and snowfall in centimeters. */
export const snowReportSnapshot = pgTable(
  "snow_report_snapshot",
  {
    id: id(),
    resortSlug: text("resort_slug").notNull(),
    new24hCm: real("new_24h_cm"),
    new48hCm: real("new_48h_cm"),
    new7dCm: real("new_7d_cm"),
    baseDepthCm: real("base_depth_cm"),
    seasonTotalCm: real("season_total_cm"),
    surface: text("surface"),
    openTrails: integer("open_trails"),
    totalTrails: integer("total_trails"),
    openLifts: integer("open_lifts"),
    totalLifts: integer("total_lifts"),
    openAcres: real("open_acres"),
    ...observation(),
  },
  (t) => [
    index("snow_report_snapshot_resort_observed_idx").on(t.resortSlug, t.observedAt),
    index("snow_report_snapshot_resort_fetched_idx").on(t.resortSlug, t.fetchedAt),
  ],
);

/** One row per resort elevation point per hour, history and forecast alike. Upserted on refresh. */
export const weatherHourly = pgTable(
  "weather_hourly",
  {
    id: id(),
    resortSlug: text("resort_slug").notNull(),
    point: weatherPoint("point").notNull(),
    ts: timestamptz("ts").notNull(),
    elevationM: real("elevation_m"),
    temperatureC: real("temperature_c"),
    snowfallCm: real("snowfall_cm"),
    snowDepthCm: real("snow_depth_cm"),
    precipitationMm: real("precipitation_mm"),
    windSpeedKmh: real("wind_speed_kmh"),
    windGustsKmh: real("wind_gusts_kmh"),
    windDirectionDeg: real("wind_direction_deg"),
    weatherCode: integer("weather_code"),
    cloudCoverPct: real("cloud_cover_pct"),
    freezingLevelM: real("freezing_level_m"),
    isForecast: boolean("is_forecast").notNull().default(false),
    source: text("source").notNull(),
    fetchedAt: timestamptz("fetched_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("weather_hourly_resort_point_ts_key").on(t.resortSlug, t.point, t.ts)],
);

export const snotelDaily = pgTable(
  "snotel_daily",
  {
    id: id(),
    stationId: text("station_id").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    snowDepthCm: real("snow_depth_cm"),
    sweMm: real("swe_mm"),
    precipAccumMm: real("precip_accum_mm"),
    tempMinC: real("temp_min_c"),
    tempMaxC: real("temp_max_c"),
    tempAvgC: real("temp_avg_c"),
    fetchedAt: timestamptz("fetched_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("snotel_daily_station_date_key").on(t.stationId, t.date)],
);

/** NWS hourly forecast for a resort's grid cell. One row per resort per hour, upserted on refresh. */
export const nwsHourly = pgTable(
  "nws_hourly",
  {
    id: id(),
    resortSlug: text("resort_slug").notNull(),
    ts: timestamptz("ts").notNull(),
    temperatureC: real("temperature_c"),
    windSpeedKmh: real("wind_speed_kmh"),
    windDirection: text("wind_direction"),
    precipProbabilityPct: real("precip_probability_pct"),
    relativeHumidityPct: real("relative_humidity_pct"),
    shortForecast: text("short_forecast"),
    isDaytime: boolean("is_daytime"),
    source: text("source").notNull(),
    fetchedAt: timestamptz("fetched_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("nws_hourly_resort_ts_key").on(t.resortSlug, t.ts)],
);

/**
 * Active NWS alerts for a resort's forecast zone and county. Each fetch replaces the resort's rows,
 * so an alert NWS cancels or lets lapse disappears on the next run.
 */
export const weatherAlert = pgTable(
  "weather_alert",
  {
    id: id(),
    resortSlug: text("resort_slug").notNull(),
    alertId: text("alert_id").notNull(),
    event: text("event").notNull(),
    headline: text("headline"),
    severity: text("severity"),
    urgency: text("urgency"),
    certainty: text("certainty"),
    areaDesc: text("area_desc"),
    description: text("description"),
    instruction: text("instruction"),
    url: text("url"),
    senderName: text("sender_name"),
    /** Issuing forecast office, e.g. `BOU`, for linking to its page on weather.gov. */
    office: text("office"),
    sentAt: timestamptz("sent_at"),
    onsetAt: timestamptz("onset_at"),
    expiresAt: timestamptz("expires_at"),
    endsAt: timestamptz("ends_at"),
    source: text("source").notNull(),
    fetchedAt: timestamptz("fetched_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("weather_alert_resort_alert_key").on(t.resortSlug, t.alertId)],
);

/** One archived webcam frame. The image is in Blob at `blob_url`; rows and blobs are pruned after 14 days. */
export const camSnapshot = pgTable(
  "cam_snapshot",
  {
    id: id(),
    cameraId: text("camera_id").notNull(),
    resortSlug: text("resort_slug").notNull(),
    capturedAt: timestamptz("captured_at").notNull(),
    blobUrl: text("blob_url").notNull(),
    width: integer("width"),
    height: integer("height"),
    bytes: integer("bytes"),
    /** Hex SHA-256 of the image, so a frozen camera's repeated frame is not stored twice. */
    sha256: text("sha256").notNull(),
    fetchedAt: timestamptz("fetched_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("cam_snapshot_camera_captured_key").on(t.cameraId, t.capturedAt),
    index("cam_snapshot_resort_captured_idx").on(t.resortSlug, t.capturedAt),
  ],
);

/**
 * One row per job or adapter execution. `adapter` is null for the job-level row the cron runner
 * writes; the `status` job adds one row per resort adapter it ran, with `adapter` set to the slug.
 */
export const adapterRun = pgTable(
  "adapter_run",
  {
    id: id(),
    job: text("job").notNull(),
    adapter: text("adapter"),
    startedAt: timestamptz("started_at").notNull(),
    finishedAt: timestamptz("finished_at").notNull(),
    durationMs: integer("duration_ms").notNull(),
    ok: boolean("ok").notNull(),
    error: text("error"),
    counts: jsonb("counts").$type<Record<string, number>>().notNull().default({}),
  },
  (t) => [
    index("adapter_run_job_started_idx").on(t.job, t.startedAt.desc()),
    index("adapter_run_job_adapter_started_idx").on(t.job, t.adapter, t.startedAt.desc()),
  ],
);

export type LiftStatusSnapshot = typeof liftStatusSnapshot.$inferSelect;
export type NewLiftStatusSnapshot = typeof liftStatusSnapshot.$inferInsert;
export type TrailStatusSnapshot = typeof trailStatusSnapshot.$inferSelect;
export type NewTrailStatusSnapshot = typeof trailStatusSnapshot.$inferInsert;
export type SnowReportSnapshot = typeof snowReportSnapshot.$inferSelect;
export type NewSnowReportSnapshot = typeof snowReportSnapshot.$inferInsert;
export type WeatherHourly = typeof weatherHourly.$inferSelect;
export type NewWeatherHourly = typeof weatherHourly.$inferInsert;
export type SnotelDaily = typeof snotelDaily.$inferSelect;
export type NewSnotelDaily = typeof snotelDaily.$inferInsert;
export type NwsHourly = typeof nwsHourly.$inferSelect;
export type NewNwsHourly = typeof nwsHourly.$inferInsert;
export type WeatherAlert = typeof weatherAlert.$inferSelect;
export type NewWeatherAlert = typeof weatherAlert.$inferInsert;
export type CamSnapshot = typeof camSnapshot.$inferSelect;
export type NewCamSnapshot = typeof camSnapshot.$inferInsert;
export type AdapterRun = typeof adapterRun.$inferSelect;
export type NewAdapterRun = typeof adapterRun.$inferInsert;
