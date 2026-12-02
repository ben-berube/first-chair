import { z } from "zod";

import { defineAdapter, type ParsedLift, type ParsedTrail } from "../define.ts";
import { inchesToCm, toLiftStatus, toTrailStatus } from "../normalize.ts";
import type { TrailDifficulty } from "../schema.ts";

// jacksonhole.com renders its mountain report from /api/all.json: lifts and trails keyed by slug,
// the snow report from three stakes, weather, and webcams. Liftie reads the same feed.

const measure = z.object({ value: z.string().optional() }).partial().nullish();

const SnowStakeSchema = z
  .object({
    seasonTotalSnow: measure,
    newSnowLast24H: measure,
    newSnowLast48H: measure,
    newSnowLast7D: measure,
    totalSnowDepth: measure,
  })
  .nullish();

export const JacksonHoleFeedSchema = z.object({
  /** When the snow report was written, with an offset. */
  lastModified: z.iso.datetime({ offset: true }),
  snow: z.object({
    midMountain: SnowStakeSchema,
    tramSummit: SnowStakeSchema,
    base: SnowStakeSchema,
  }),
  lifts: z.record(
    z.string(),
    z.object({ id: z.string().min(1), name: z.string().min(1), openingStatus: z.string().min(1) }),
  ),
  trails: z.record(
    z.string(),
    z.object({
      id: z.string().min(1),
      name: z.string().min(1),
      /** Missing for runs the report doesn't list yet. */
      openingStatus: z.string().min(1).nullish(),
      trailLevel: z.string().nullish(),
      trailType: z.string().nullish(),
      groomingStatus: z.string().nullish(),
    }),
  ),
});

type SnowStake = z.infer<typeof SnowStakeSchema>;

const LEVELS: Record<string, TrailDifficulty | undefined> = {
  GREEN_CIRCLE: "green",
  BLUE_SQUARE: "blue",
  DOUBLE_BLUE_SQUARE: "blue",
  BLACK_DIAMOND: "black",
  DOUBLE_BLACK_DIAMOND: "double-black",
  TERRAIN_PARKS: "terrain-park",
};

const word = (status: string) => status.replace(/_/g, " ").toLowerCase();

/** `"10,000"`, `"4"`, or nothing; inches to centimeters. */
function cm(measure: { value?: string } | null | undefined): number | undefined {
  const text = measure?.value?.replace(/,/g, "").trim();
  return text && /^\d+(\.\d+)?$/.test(text) ? inchesToCm(Number(text)) : undefined;
}

/** The mid-mountain stake, then the tram summit, then the base: whichever reports a depth. */
function stake(snow: z.infer<typeof JacksonHoleFeedSchema>["snow"]): SnowStake {
  return [snow.midMountain, snow.tramSummit, snow.base].find(
    (s) => s && (cm(s.totalSnowDepth) ?? cm(s.newSnowLast24H)) !== undefined,
  );
}

export const jacksonHole = defineAdapter({
  slug: "jackson-hole",
  source: { url: "https://www.jacksonhole.com/api/all.json", format: "json" },
  schema: JacksonHoleFeedSchema,
  parse(feed) {
    const lifts: ParsedLift[] = Object.values(feed.lifts).map((lift) => ({
      sourceId: lift.id,
      name: lift.name.trim(),
      status: toLiftStatus(word(lift.openingStatus)),
      raw: lift.openingStatus,
    }));
    if (!lifts.length) throw new Error("jackson-hole: all.json listed no lifts");

    const trails: ParsedTrail[] = Object.values(feed.trails).flatMap((trail) =>
      trail.openingStatus
        ? [
            {
              sourceId: trail.id,
              name: trail.name.trim(),
              status: toTrailStatus(word(trail.openingStatus)),
              raw: trail.openingStatus,
              difficulty: LEVELS[trail.trailLevel ?? ""],
              groomed: /^groomed/i.test(trail.groomingStatus ?? ""),
            },
          ]
        : [],
    );

    const s = stake(feed.snow);
    const isOpen = (item: { status: string }) =>
      item.status === "open" || item.status === "groomed";
    return {
      lifts,
      trails,
      snow: {
        new24h: cm(s?.newSnowLast24H),
        new48h: cm(s?.newSnowLast48H),
        new7d: cm(s?.newSnowLast7D),
        baseDepth: cm(s?.totalSnowDepth),
        seasonTotal: cm(s?.seasonTotalSnow),
        openLifts: lifts.filter(isOpen).length,
        totalLifts: lifts.length,
        openTrails: trails.filter(isOpen).length,
        totalTrails: trails.length,
        observedAt: feed.lastModified,
      },
    };
  },
});
