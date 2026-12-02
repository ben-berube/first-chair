import { z } from "zod";

import { defineAdapter, type ParsedLift, type ParsedTrail, type ResortAdapter } from "../define.ts";
import { inchesToCm, toLiftStatus, toTrailStatus } from "../normalize.ts";
import type { TrailDifficulty } from "../schema.ts";
import { localTimeToIso } from "../time.ts";

// Powdr resorts (Copper Mountain, Eldora, Snowbird) render their trail reports from the "DOR" API on
// api.<resort>.com: `lift-trail-report` lists every lift and trail by sector, and `snow-reports`
// holds the daily snow reports, newest first. Liftie reads the same API's `drupal/lifts` view.

const sector = z.object({ name: z.string() }).nullish();
const season = z.string();

const LiftSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  status: z.string().min(1),
  season,
  sector,
  hours: z.string().nullish(),
  wait_time: z.union([z.string(), z.number()]).nullish(),
});

const TrailSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  status: z.string().min(1),
  season,
  type: z.string(),
  /** False for entries the resort's own report hides, such as the Rocky Mountain Coaster. */
  include: z.boolean().nullish(),
  sector,
  groom_status: z.string().nullish(),
  difficulty: z.string().nullish(),
  properties: z.object({ area: z.number().nullish() }).nullish(),
});

const SnowReportSchema = z.object({
  date: z.string(),
  location: z.object({ name: z.string() }).nullish(),
  base_depth: z.number().nullish(),
  unit_of_measurement: z.enum(["in", "cm"]),
  computed: z.object({
    "24_hour": z.number().nullish(),
    "48_hour": z.number().nullish(),
    "7_day": z.number().nullish(),
    total: z.number().nullish(),
  }),
});

export const PowdrFeedSchema = z.object({
  report: z.object({ lift: z.array(LiftSchema).min(1), trail: z.array(TrailSchema) }),
  snow: z.array(SnowReportSchema).min(1),
});

export type PowdrFeed = z.infer<typeof PowdrFeedSchema>;
type PowdrSnowReport = z.infer<typeof SnowReportSchema>;

export const powdrUrls = (host: string) => ({
  report: `https://${host}/api/v1/dor/lift-trail-report`,
  snow: `https://${host}/api/v1/dor/drupal/snow-reports?sort=date&direction=desc`,
});

const WINTER = new Set(["winter", "all"]);
/** Ski terrain. The report also carries bike, hiking, uphill, and Nordic trails. */
const ALPINE = "alpine_trail";
const TERRAIN_PARK = "terrain_park_trail";

const DIFFICULTIES: Record<string, TrailDifficulty | undefined> = {
  easiest: "green",
  more_difficult: "blue",
  most_difficult: "black",
  extreme: "double-black",
  extreme_terrain: "double-black",
};

const blank = (value: string | null | undefined) => value?.trim() || undefined;

function waitMinutes(value: string | number | null | undefined): number | undefined {
  const minutes = typeof value === "number" ? value : Number(blank(value) ?? Number.NaN);
  return Number.isInteger(minutes) && minutes >= 0 ? minutes : undefined;
}

/** The newest report from the primary snow stake, whatever order the API returns them in. */
function latestReport(reports: PowdrSnowReport[]): PowdrSnowReport {
  const primary = reports.filter((r) => r.location?.name === "Primary");
  return [...(primary.length ? primary : reports)].sort((a, b) => b.date.localeCompare(a.date))[0]!;
}

export type PowdrOptions = {
  slug: string;
  /** API host, such as `api.coppercolorado.com`. */
  host: string;
  /** Snow report dates are local wall time with no offset. */
  timezone: string;
};

export function powdrAdapter({ slug, host, timezone }: PowdrOptions): ResortAdapter {
  return defineAdapter({
    slug,
    source: { urls: powdrUrls(host), format: "json" },
    schema: PowdrFeedSchema,
    parse({ report, snow }) {
      const lifts: ParsedLift[] = report.lift
        .filter((lift) => WINTER.has(lift.season))
        .map((lift) => ({
          sourceId: lift.id,
          name: lift.name.trim(),
          status: toLiftStatus(lift.status.replace(/_/g, " ")),
          raw: lift.status,
          zone: blank(lift.sector?.name),
          waitMinutes: waitMinutes(lift.wait_time),
          hours: blank(lift.hours),
        }));
      if (!lifts.length) throw new Error(`${slug}: the lift-trail report listed no winter lifts`);

      const skiTerrain = report.trail.filter(
        (trail) =>
          trail.include !== false &&
          WINTER.has(trail.season) &&
          (trail.type === ALPINE || trail.type === TERRAIN_PARK),
      );
      const trails: ParsedTrail[] = skiTerrain.map((trail) => ({
        sourceId: trail.id,
        name: trail.name.trim(),
        status: toTrailStatus(trail.status.replace(/_/g, " ")),
        raw: trail.status,
        zone: blank(trail.sector?.name),
        difficulty:
          trail.type === TERRAIN_PARK ? "terrain-park" : DIFFICULTIES[trail.difficulty ?? ""],
        groomed: /^groomed/.test(trail.groom_status ?? ""),
      }));

      // The resort's own page counts "Acres of Skiing" as the area of its open alpine trails.
      const openAcres = skiTerrain
        .filter((trail) => trail.type === ALPINE && trail.status === "open")
        .reduce((acres, trail) => acres + (trail.properties?.area ?? 0), 0);

      const latest = latestReport(snow);
      const depth = (value: number | null | undefined) =>
        value === null || value === undefined || value < 0
          ? undefined
          : latest.unit_of_measurement === "in"
            ? inchesToCm(value)
            : value;
      const isOpen = (item: { status: string }) =>
        item.status === "open" || item.status === "groomed";

      return {
        lifts,
        trails,
        snow: {
          new24h: depth(latest.computed["24_hour"]),
          new48h: depth(latest.computed["48_hour"]),
          new7d: depth(latest.computed["7_day"]),
          baseDepth: depth(latest.base_depth),
          seasonTotal: depth(latest.computed.total),
          openLifts: lifts.filter(isOpen).length,
          totalLifts: lifts.length,
          openTrails: trails.filter(isOpen).length,
          totalTrails: trails.length,
          openAcres: Math.round(openAcres * 10) / 10,
          observedAt: localTimeToIso(latest.date, timezone),
        },
      };
    },
  });
}
