import { z } from "zod";

import { defineAdapter, type ParsedLift, type ParsedTrail, type ResortAdapter } from "../define.ts";
import { inchesToCm, toLiftStatus, toTrailStatus } from "../normalize.ts";
import type { TrailDifficulty } from "../schema.ts";
import { localWeekday } from "../time.ts";

// Alterra resorts (Winter Park, Steamboat, Arapahoe Basin, Mammoth, Palisades Tahoe, Deer Valley,
// Solitude, Crystal Mountain) render their mountain report pages from the MountainPowder feed: one
// request with every lift and trail grouped by mountain area, plus the snow report. Liftie reads the
// same feed's /lifts view.

/** `2026-12-01T18:07:35-0700`, normalized to `-07:00` so the contract's ISO check accepts it. */
const feedTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:?\d{2}$/, "expected a feed timestamp")
  .transform((value) => value.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));

/** Numbers arrive as numbers or strings, and as `"--"` or `"9 - 18"` when there is no single value. */
const feedValue = z.union([z.string(), z.number()]).nullish();

const LiftSchema = z.object({
  Id: z.number(),
  Name: z.string(),
  StatusEnglish: z.string().min(1),
  LiftType: z.string().nullish(),
  Hours: z
    .record(z.string(), z.object({ Open: z.string(), Close: z.string() }).partial().nullish())
    .nullish()
    .catch(null),
  WaitTime: feedValue,
});

const TrailSchema = z.object({
  Id: z.number(),
  Name: z.string(),
  StatusEnglish: z.string().min(1),
  Difficulty: z.string().nullish(),
  TrailIcon: z.string().nullish(),
  Grooming: z.string().nullish(),
});

const SnowAreaSchema = z
  .object({
    BaseIn: feedValue,
    Last24HoursIn: feedValue,
    Last48HoursIn: feedValue,
    Last7DaysIn: feedValue,
  })
  .nullish();

export const MtnPowderFeedSchema = z.object({
  Name: z.string(),
  LastUpdate: feedTime,
  SnowReport: z.object({
    LastUpdate: feedTime,
    BaseConditions: z.string().nullish(),
    OpenTerrainAcres: feedValue,
    SeasonTotalIn: feedValue,
    BaseArea: SnowAreaSchema,
    MidMountainArea: SnowAreaSchema,
    SummitArea: SnowAreaSchema,
  }),
  MountainAreas: z
    .array(
      z.object({
        Name: z.string(),
        Lifts: z.array(LiftSchema),
        Trails: z.array(TrailSchema),
      }),
    )
    .min(1),
});

export type MtnPowderFeed = z.infer<typeof MtnPowderFeedSchema>;
export type MtnPowderLift = z.infer<typeof LiftSchema>;
type SnowArea = z.infer<typeof SnowAreaSchema>;

export const mtnPowderFeedUrl = (resortId: number) =>
  `https://mtnpowder.com/feed?resortId=${resortId}`;

const TRAIL_ICONS: Record<string, TrailDifficulty | undefined> = {
  GreenCircle: "green",
  BlueSquare: "blue",
  BlueBlueSquare: "blue",
  BlueBlackSquare: "black",
  BlackDiamond: "black",
  DoubleBlackDiamond: "double-black",
  ExtremeTerrain: "double-black",
  Park: "terrain-park",
  Halfpipe: "terrain-park",
};

/**
 * Trails that aren't ski runs: snowshoe loops and uphill routes share the feed with the alpine
 * terrain. Matched against both `TrailIcon` and `Difficulty`.
 */
const NOT_SKI_TERRAIN = new Set(["Snowshoe", "UphillArrow", "Uphill Access"]);

const blank = (value: string | null | undefined) => {
  const text = value?.trim();
  return !text || /^-+$/.test(text) ? undefined : text;
};

/** A plain number, or undefined for `"--"`, ranges, and anything else that isn't one value. */
export function feedNumber(value: string | number | null | undefined): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : undefined;
  const text = blank(value);
  return text && /^\d+(\.\d+)?$/.test(text) ? Number(text) : undefined;
}

const cm = (value: string | number | null | undefined) => {
  const inches = feedNumber(value);
  return inches === undefined ? undefined : inchesToCm(inches);
};

/**
 * The snow stake the report reads from: mid-mountain, then summit, then base, whichever reports
 * anything. Arapahoe Basin fills in only mid-mountain.
 */
function snowArea(report: MtnPowderFeed["SnowReport"]): SnowArea {
  const areas = [report.MidMountainArea, report.SummitArea, report.BaseArea];
  return areas.find(
    (area) => area && [area.BaseIn, area.Last24HoursIn].some((v) => feedNumber(v) !== undefined),
  );
}

function todaysHours(lift: MtnPowderLift, timezone: string, at: Date): string | undefined {
  const today = lift.Hours?.[localWeekday(timezone, at)];
  const open = blank(today?.Open);
  const close = blank(today?.Close);
  // Lifts closed all day list "Closed" for both.
  return open && close && /\d/.test(open) && /\d/.test(close) ? `${open} - ${close}` : undefined;
}

export type MtnPowderOptions = {
  slug: string;
  resortId: number;
  /** For reading today's lift hours off the weekly schedule. */
  timezone: string;
  /** Mountain areas that aren't ski terrain, such as boundary gates. */
  skipAreas?: readonly string[];
  /** Entries in the lift list the resort doesn't count as lifts, such as a mid-station. */
  skipLift?: (lift: MtnPowderLift) => boolean;
  /** The `zone` for a mountain area. Defaults to the area's own name. */
  zone?: (area: string) => string;
};

export function mtnPowderAdapter(options: MtnPowderOptions): ResortAdapter {
  const { slug, timezone } = options;
  const skipAreas = new Set(options.skipAreas ?? []);
  const zoneOf = options.zone ?? ((area: string) => area);

  return defineAdapter({
    slug,
    source: { url: mtnPowderFeedUrl(options.resortId), format: "json" },
    schema: MtnPowderFeedSchema,
    parse(feed, ctx) {
      const now = ctx.now();
      const areas = feed.MountainAreas.filter((area) => !skipAreas.has(area.Name.trim()));

      const lifts: ParsedLift[] = areas.flatMap((area) =>
        area.Lifts.filter((lift) => !options.skipLift?.(lift)).map((lift) => ({
          sourceId: String(lift.Id),
          name: lift.Name.trim(),
          status: toLiftStatus(lift.StatusEnglish.replace(/_/g, " ")),
          raw: lift.StatusEnglish,
          zone: zoneOf(area.Name.trim()),
          waitMinutes: feedNumber(lift.WaitTime),
          hours: todaysHours(lift, timezone, now),
        })),
      );
      if (!lifts.length) throw new Error(`${slug}: the MountainPowder feed listed no lifts`);

      const trails: ParsedTrail[] = areas.flatMap((area) =>
        area.Trails.filter(
          (trail) =>
            !NOT_SKI_TERRAIN.has(trail.TrailIcon ?? "") &&
            !NOT_SKI_TERRAIN.has(trail.Difficulty ?? ""),
        ).map((trail) => ({
          sourceId: String(trail.Id),
          name: trail.Name.trim(),
          status: toTrailStatus(trail.StatusEnglish.replace(/_/g, " ")),
          raw: trail.StatusEnglish,
          zone: zoneOf(area.Name.trim()),
          difficulty: TRAIL_ICONS[trail.TrailIcon ?? ""],
          groomed: trail.Grooming === "Yes",
        })),
      );

      const report = feed.SnowReport;
      const area = snowArea(report);
      const isOpen = (item: { status: string }) =>
        item.status === "open" || item.status === "groomed";
      return {
        observedAt: feed.LastUpdate,
        lifts,
        trails,
        snow: {
          new24h: cm(area?.Last24HoursIn),
          new48h: cm(area?.Last48HoursIn),
          new7d: cm(area?.Last7DaysIn),
          baseDepth: cm(area?.BaseIn),
          seasonTotal: cm(report.SeasonTotalIn),
          surface: blank(report.BaseConditions),
          openLifts: lifts.filter(isOpen).length,
          totalLifts: lifts.length,
          openTrails: trails.filter(isOpen).length,
          totalTrails: trails.length,
          openAcres: feedNumber(report.OpenTerrainAcres),
          observedAt: report.LastUpdate,
        },
      };
    },
  });
}
