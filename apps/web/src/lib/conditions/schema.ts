import { z } from "zod";

export const CONDITIONS_SOURCES = ["resort-report", "open-meteo", "snotel", "nws"] as const;
export const ALERT_KINDS = ["winter", "wind", "avalanche"] as const;
export const UNIT_SYSTEMS = ["imperial", "metric"] as const;

/** What the panel can say about the resort's own snow report at the moment shown. */
export const REPORT_STATUSES = [
  /** The report's numbers are in the document. */
  "reported",
  /** The resort has no status adapter, so there is never a report. */
  "no-adapter",
  /** The resort has an adapter but no snow report has been stored. */
  "no-report",
  /** A report exists, but it describes today and the moment shown is another time. */
  "not-at-moment",
  /** The status feed could not be read. */
  "unavailable",
] as const;

const isoDateTime = z.iso.datetime({ offset: true });
const Source = z.enum(CONDITIONS_SOURCES);
const Point = z.enum(["base", "mid", "summit"]);

/** One number and where it came from. Units are the document's `units`. */
export const ReadingSchema = z.strictObject({
  value: z.number(),
  source: Source,
  /** The time the value describes: the report's observation, the model hour, or the SNOTEL day. */
  at: z.union([isoDateTime, z.iso.date()]),
  /** True for model output, false for something a person or a sensor measured. */
  estimate: z.boolean(),
  /** The weather point a model value was read at. */
  point: Point.optional(),
  /** The SNOTEL station triplet a reading came from. */
  stationId: z.string().optional(),
});

/** New snow over one window: the resort's number and the model's, either of which can be missing. */
export const SnowTotalSchema = z.strictObject({
  report: ReadingSchema.nullable(),
  model: ReadingSchema.nullable(),
});

export const WindSchema = z.strictObject({
  speed: z.number().nonnegative(),
  gust: z.number().nonnegative(),
  /** Meteorological: where the wind blows from, clockwise from north. */
  fromDeg: z.number().min(0).max(360),
  compass: z.string(),
  source: z.literal("open-meteo"),
  at: isoDateTime,
  estimate: z.literal(true),
});

export const ElevationConditionsSchema = z.strictObject({
  point: z.enum(["base", "summit"]),
  elevation: z.number(),
  temperature: ReadingSchema.nullable(),
  wind: WindSchema.nullable(),
});

export const NextStormSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("storm"),
    /** Start of the first hour of snow in the storm. */
    startsAt: isoDateTime,
    /** End of its last hour of snow, or the end of the forecast if it is still snowing there. */
    endsAt: isoDateTime,
    /** Snow over the whole storm at `point`. */
    total: z.number().nonnegative(),
    /** The most that falls in any 12 hours of it, which is what made it a storm (more than 5 cm). */
    peak12h: z.number().nonnegative(),
    point: Point,
    source: z.literal("open-meteo"),
    estimate: z.literal(true),
  }),
  z.strictObject({
    kind: z.literal("dry"),
    /** The end of the forecast hours that were scanned. */
    through: isoDateTime,
    /** Snow over the scanned hours: never more than 5 cm in any 12. */
    total: z.number().nonnegative(),
    point: Point,
    source: z.literal("open-meteo"),
    estimate: z.literal(true),
  }),
  z.strictObject({ kind: z.literal("unknown") }),
]);

export const AlertSchema = z.strictObject({
  id: z.string(),
  event: z.string(),
  kind: z.enum(ALERT_KINDS),
  headline: z.string().nullable(),
  severity: z.string().nullable(),
  onsetAt: isoDateTime.nullable(),
  endsAt: isoDateTime.nullable(),
  /** The issuing office by name, e.g. `NWS Boulder CO`. */
  senderName: z.string().nullable(),
  /** The issuing office's page on weather.gov, or the resort's point forecast there when the office is unknown. */
  officeUrl: z.url(),
  source: z.literal("nws"),
});

export const SnowfallDaySchema = z.strictObject({
  from: isoDateTime,
  to: isoDateTime,
  snowfall: z.number().nonnegative(),
  forecast: z.boolean(),
});

/**
 * `GET /api/resorts/[slug]/conditions`, and what the Conditions panel renders at the timeline moment: the resort's
 * snow report first, then model and SNOTEL data. Every number is metric, in `units`, and carries its `source`.
 */
export const ConditionsSchema = z.strictObject({
  resortSlug: z.string(),
  /** The moment described. The API always answers for now. */
  at: isoDateTime,
  /** When the document was composed. */
  now: isoDateTime,
  /** `at` is within half an hour of `now`. */
  isNow: z.boolean(),
  units: z.strictObject({
    snow: z.literal("cm"),
    depth: z.literal("cm"),
    temperature: z.literal("C"),
    speed: z.literal("km/h"),
    elevation: z.literal("m"),
  }),
  /** What the UI shows before the reader picks: imperial for US and Canadian resorts, metric elsewhere. */
  defaultUnitSystem: z.enum(UNIT_SYSTEMS),
  report: z.strictObject({
    status: z.enum(REPORT_STATUSES),
    observedAt: isoDateTime.nullable(),
    /** The status feed is older than it should be during operating hours. */
    stale: z.boolean(),
    url: z.url().nullable(),
  }),
  newSnow: z.strictObject({
    h24: SnowTotalSchema,
    h48: SnowTotalSchema,
    d7: SnowTotalSchema,
  }),
  baseDepth: z.strictObject({
    report: ReadingSchema.nullable(),
    /** The nearest mapped SNOTEL station with a depth on or before the moment's day. */
    snotel: ReadingSchema.nullable(),
  }),
  seasonTotal: ReadingSchema.nullable(),
  surface: z
    .strictObject({ value: z.string(), source: z.literal("resort-report"), at: isoDateTime })
    .nullable(),
  elevations: z.array(ElevationConditionsSchema),
  freezingLevel: ReadingSchema.nullable(),
  nextStorm: NextStormSchema,
  alerts: z.strictObject({
    /** NWS covers US resorts only; elsewhere the list is always empty. */
    supported: z.boolean(),
    items: z.array(AlertSchema),
  }),
  /** Seven 24-hour windows back from now and three forward, on the timeline's axis. */
  snowfall: z.strictObject({
    point: Point,
    source: z.literal("open-meteo"),
    days: z.array(SnowfallDaySchema),
  }),
});

export type ConditionsSource = (typeof CONDITIONS_SOURCES)[number];
export type AlertKind = (typeof ALERT_KINDS)[number];
export type UnitSystem = (typeof UNIT_SYSTEMS)[number];
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export type Reading = z.infer<typeof ReadingSchema>;
export type SnowTotal = z.infer<typeof SnowTotalSchema>;
export type Wind = z.infer<typeof WindSchema>;
export type ElevationConditions = z.infer<typeof ElevationConditionsSchema>;
export type NextStorm = z.infer<typeof NextStormSchema>;
export type ConditionsAlert = z.infer<typeof AlertSchema>;
export type SnowfallDay = z.infer<typeof SnowfallDaySchema>;
export type Conditions = z.infer<typeof ConditionsSchema>;
