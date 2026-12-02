import { z } from "zod";

import { defineAdapter, type ParsedLift, type ParsedTrail, type ResortAdapter } from "../define.ts";
import { inchesToCm, toDifficulty, toLiftStatus, toTrailStatus } from "../normalize.ts";
import type { TrailDifficulty } from "../schema.ts";

// Boyne resorts (Big Sky) render their conditions pages from their site's /api/reportpal route: one
// request with every lift, trail, and terrain park grouped by area, plus the snow report and the
// resort-wide counts. Liftie reads the older Boyne feed on azure-api.net, which has lifts only.

const id = z.union([z.number(), z.string().min(1)]);

const LiftSchema = z.object({
  id,
  name: z.string().min(1),
  status: z.string(),
  openTime: z.string().nullish(),
  closeTime: z.string().nullish(),
  /** Minutes; some lifts send `""` instead of null. */
  skierWaitTime: z.union([z.number(), z.string().regex(/^\s*\d*\s*$/)]).nullish(),
});

const TrailSchema = z.object({
  id,
  name: z.string().min(1),
  status: z.string(),
  difficulty: z.string().nullish(),
  groomed: z.boolean().nullish(),
});

const depth = z.object({ inches: z.string() }).nullish();

export const ReportPalFeedSchema = z.object({
  currentConditions: z.object({
    resortwide: z.object({ areaOpen: z.object({ acres: z.number().nullish() }).nullish() }),
    resortLocations: z.object({
      location: z
        .array(
          z.object({
            name: z.string(),
            primarySurface: z.string().nullish(),
            snow24Hours: depth,
            snow48Hours: depth,
            snow7Days: depth,
            snowSeasonTotal: depth,
            base: depth,
          }),
        )
        .min(1),
    }),
  }),
  facilities: z.object({
    areas: z.object({
      area: z
        .array(
          z.object({
            name: z.string(),
            lifts: z.object({ lift: z.array(LiftSchema).nullish() }).nullish(),
            trails: z.object({ trail: z.array(TrailSchema).nullish() }).nullish(),
            freestyleTerrain: z
              .object({
                parks: z.object({ park: z.array(TrailSchema).nullish() }).nullish(),
                pipes: z.object({ pipe: z.array(TrailSchema).nullish() }).nullish(),
              })
              .nullish(),
          }),
        )
        .min(1),
    }),
  }),
});

type ReportPalFeed = z.infer<typeof ReportPalFeedSchema>;
type ReportPalTrail = z.infer<typeof TrailSchema>;

export const reportPalUrl = (host: string, resortName: string) =>
  `https://${host}/api/reportpal?resortName=${resortName}&useReportPal=true`;

/** Big Sky grades blue-black as "advanced intermediate" and Lone Peak's chutes as "high exposure". */
const DIFFICULTIES: Record<string, TrailDifficulty | undefined> = {
  "advanced intermediate": "black",
  "high exposure": "double-black",
};

const blank = (value: string | null | undefined) => value?.trim() || undefined;

function waitMinutes(value: number | string | null | undefined): number | undefined {
  const minutes = typeof value === "string" ? (blank(value) ? Number(value) : undefined) : value;
  return Number.isInteger(minutes) && minutes! >= 0 ? minutes! : undefined;
}

function cm(value: { inches: string } | null | undefined): number | undefined {
  const text = value?.inches.trim();
  return text && /^\d+(\.\d+)?$/.test(text) ? inchesToCm(Number(text)) : undefined;
}

/** The resort's own counts treat a scenic-only lift as open. */
function liftStatus(status: string) {
  return /scenic/i.test(status) ? ("open" as const) : toLiftStatus(status);
}

function trail(area: string, item: ReportPalTrail, park: boolean): ParsedTrail {
  const difficulty = (item.difficulty ?? "").trim().toLowerCase();
  return {
    // Trail ids are only unique within an area: Big Sky reuses one for runs in two areas.
    sourceId: `${area}/${item.id}`,
    name: item.name.trim(),
    status: toTrailStatus(item.status),
    raw: blank(item.status),
    zone: area,
    difficulty: park ? "terrain-park" : (DIFFICULTIES[difficulty] ?? toDifficulty(difficulty)),
    groomed: item.groomed === true,
  };
}

function parse(slug: string, feed: ReportPalFeed) {
  const areas = feed.facilities.areas.area;

  const lifts: ParsedLift[] = areas.flatMap((area) =>
    (area.lifts?.lift ?? []).map((lift) => {
      const open = blank(lift.openTime);
      const close = blank(lift.closeTime);
      return {
        sourceId: String(lift.id),
        name: lift.name.trim(),
        status: liftStatus(lift.status),
        raw: blank(lift.status),
        zone: area.name.trim(),
        waitMinutes: waitMinutes(lift.skierWaitTime),
        hours: open && close ? `${open} - ${close}` : undefined,
      };
    }),
  );
  if (!lifts.length) throw new Error(`${slug}: the ReportPal feed listed no lifts`);

  const trails: ParsedTrail[] = areas.flatMap((area) => {
    const zone = area.name.trim();
    const terrain = area.freestyleTerrain;
    return [
      ...(area.trails?.trail ?? []).map((t) => trail(zone, t, false)),
      ...(terrain?.parks?.park ?? []).map((t) => trail(zone, t, true)),
      ...(terrain?.pipes?.pipe ?? []).map((t) => trail(zone, t, true)),
    ];
  });

  const location = feed.currentConditions.resortLocations.location[0]!;
  const isOpen = (item: { status: string }) => item.status === "open" || item.status === "groomed";
  return {
    lifts,
    trails,
    snow: {
      new24h: cm(location.snow24Hours),
      new48h: cm(location.snow48Hours),
      new7d: cm(location.snow7Days),
      baseDepth: cm(location.base),
      seasonTotal: cm(location.snowSeasonTotal),
      surface: blank(location.primarySurface),
      openLifts: lifts.filter(isOpen).length,
      totalLifts: lifts.length,
      openTrails: trails.filter(isOpen).length,
      totalTrails: trails.length,
      openAcres: feed.currentConditions.resortwide.areaOpen?.acres ?? undefined,
    },
  };
}

export type ReportPalOptions = {
  slug: string;
  /** The resort's web host, such as `www.bigskyresort.com`. */
  host: string;
  /** Boyne's resort code, such as `bs`. */
  resortName: string;
};

export function reportPalAdapter({ slug, host, resortName }: ReportPalOptions): ResortAdapter {
  return defineAdapter({
    slug,
    source: { url: reportPalUrl(host, resortName), format: "json" },
    schema: ReportPalFeedSchema,
    parse: (feed) => parse(slug, feed),
  });
}
