import { z } from "zod";

import { defineAdapter, type ParsedLift, type ParsedTrail, type ResortAdapter } from "../define.ts";
import { inchesToCm, toDifficulty, toLiftStatus } from "../normalize.ts";
import { localTimeToIso } from "../time.ts";

// aspensnowmass.com renders each mountain's lift status, snow report, and grooming report from three
// JSON feeds that take a `mountain` parameter. Without it, the snow report sums all four mountains.
// Liftie reads the same LiftStatus feed.

const TIMEZONE = "America/Denver";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** `12:37 PM Dec 02, 2026`, Aspen wall time. */
const REPORT_TIME = /^(\d{1,2}):(\d{2}) (AM|PM) ([A-Z][a-z]{2}) (\d{1,2}), (\d{4})$/;

const reportTime = z
  .string()
  .refine(
    (value) => MONTHS.includes(REPORT_TIME.exec(value.trim())?.[4] ?? ""),
    "expected a time like 12:37 PM Dec 02, 2026",
  );

const depth = z.object({ inches: z.string() }).nullish();
const count = z.object({ openCount: z.number(), totalCount: z.number() }).nullish();

export const AspenFeedSchema = z.object({
  lifts: z.object({
    liftStatuses: z
      .array(
        z.object({
          liftName: z.string().min(1),
          status: z.string().min(1),
          area: z.string().nullish(),
          hoursOfOperation: z.string().nullish(),
        }),
      )
      .min(1),
  }),
  snow: z.object({
    lastUpdated: reportTime.nullish(),
    snow24Hours: depth,
    snow48Hours: depth,
    snow7Days: depth,
    snowBase: depth,
    acres: count,
  }),
  grooming: z.object({
    areas: z.array(
      z.object({
        name: z.string(),
        trails: z.array(
          z.object({
            name: z.string().min(1),
            isOpen: z.boolean(),
            isGroomed: z.boolean().nullish(),
            difficulty: z.string().nullish(),
          }),
        ),
      }),
    ),
  }),
});

type AspenFeed = z.infer<typeof AspenFeedSchema>;

export type AspenMountain = "AspenMountain" | "AspenHighlands" | "Buttermilk" | "Snowmass";

export const aspenSnowmassUrls = (mountain: AspenMountain) => ({
  lifts: `https://www.aspensnowmass.com/AspenSnowmass/LiftStatus/Feed?mountain=${mountain}`,
  snow: `https://www.aspensnowmass.com/AspenSnowmass/SnowReport/Feed?mountain=${mountain}`,
  grooming: `https://www.aspensnowmass.com/AspenSnowmass/GroomingReport/Feed?mountain=${mountain}`,
});

/** Uphill routes are listed with the runs in the grooming report. */
const NOT_SKI_AREAS = new Set(["Uphill Routes"]);

function cm(value: { inches: string } | null | undefined): number | undefined {
  const text = value?.inches.trim();
  return text && /^\d+(\.\d+)?$/.test(text) ? inchesToCm(Number(text)) : undefined;
}

/** `9:00 AM - 3:30 PM`, or undefined for placeholders such as `Varies - ` and `0:00 - 0:00`. */
function hours(value: string | null | undefined): string | undefined {
  const [open, close, ...rest] = (value ?? "").split("-").map((part) => part.trim());
  return open && close && !rest.length && /\d/.test(open) && /\d/.test(close) && open !== close
    ? `${open} - ${close}`
    : undefined;
}

export function aspenReportTimeToIso(value: string): string {
  const [, h, mi, ampm, mon, d, y] = REPORT_TIME.exec(value.trim())!;
  const hour = (Number(h) % 12) + (ampm === "PM" ? 12 : 0);
  const month = MONTHS.indexOf(mon!) + 1;
  const pad = (n: number | string) => String(n).padStart(2, "0");
  return localTimeToIso(`${y}-${pad(month)}-${pad(d!)} ${pad(hour)}:${mi}`, TIMEZONE);
}

function parse(slug: string, { lifts: liftFeed, snow, grooming }: AspenFeed) {
  const lifts: ParsedLift[] = liftFeed.liftStatuses.map((lift) => ({
    sourceId: lift.liftName.trim(),
    name: lift.liftName.trim(),
    status: toLiftStatus(lift.status),
    raw: lift.status,
    zone: lift.area?.trim() || undefined,
    hours: hours(lift.hoursOfOperation),
  }));

  // A run whose rating changes partway down is listed once per segment under the same name, each
  // with its own difficulty, so later segments carry the rating in their id.
  const used = new Set<string>();
  const trailId = (area: string, name: string, difficulty: string | null | undefined) => {
    let id = `${area}/${name}`;
    if (used.has(id)) id = `${id} (${difficulty?.trim() || "unrated"})`;
    for (let n = 2; used.has(id); n++) id = `${area}/${name} #${n}`;
    used.add(id);
    return id;
  };

  const trails: ParsedTrail[] = grooming.areas
    .filter((area) => !NOT_SKI_AREAS.has(area.name.trim()))
    .flatMap((area) =>
      area.trails.map((trail) => ({
        sourceId: trailId(area.name.trim(), trail.name.trim(), trail.difficulty),
        name: trail.name.trim(),
        status: trail.isOpen ? ("open" as const) : ("closed" as const),
        zone: area.name.trim(),
        difficulty: toDifficulty(trail.difficulty),
        groomed: trail.isGroomed === true,
      })),
    );
  if (!trails.length) throw new Error(`${slug}: the grooming report listed no trails`);

  const isOpen = (item: { status: string }) => item.status === "open";
  return {
    lifts,
    trails,
    snow: {
      new24h: cm(snow.snow24Hours),
      new48h: cm(snow.snow48Hours),
      new7d: cm(snow.snow7Days),
      baseDepth: cm(snow.snowBase),
      openLifts: lifts.filter(isOpen).length,
      totalLifts: lifts.length,
      openTrails: trails.filter(isOpen).length,
      totalTrails: trails.length,
      openAcres: snow.acres?.openCount,
      observedAt: snow.lastUpdated ? aspenReportTimeToIso(snow.lastUpdated) : undefined,
    },
  };
}

export function aspenSnowmassAdapter(slug: string, mountain: AspenMountain): ResortAdapter {
  return defineAdapter({
    slug,
    source: { urls: aspenSnowmassUrls(mountain), format: "json" },
    schema: AspenFeedSchema,
    parse: (feed) => parse(slug, feed),
  });
}
