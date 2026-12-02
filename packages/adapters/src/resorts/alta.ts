import { z } from "zod";

import {
  AdapterValidationError,
  defineAdapter,
  type ParsedLift,
  type ParsedTrail,
} from "../define.ts";
import type { CheerioAPI } from "../html.ts";
import { inchesToCm, toDifficulty, toTrailStatus } from "../normalize.ts";
import { localTimeToIso } from "../time.ts";

// alta.com has no JSON endpoint: its lift and terrain status page embeds everything it renders as
// `window.Alta = {...};` in an inline script. Liftie reads the same object.

const SLUG = "alta";
const MARKER = "window.Alta = ";

const RunSchema = z.object({
  id: z.number(),
  name: z.string().min(1),
  status: z.string().min(1),
  groomed: z.boolean().nullish(),
  difficulty: z.string().nullish(),
});

const amount = z
  .string()
  .regex(/^\d+(\.\d+)?$/, "expected a number")
  .nullish();

export const AltaDataSchema = z.object({
  conditions: z.object({
    /** Alta wall time, `2026-12-02 12:00:00`. */
    dated_at: z.string(),
    last24: amount,
    base_depth: amount,
    year_to_date: amount,
  }),
  liftStatus: z.object({
    lifts: z
      .array(
        z.object({
          id: z.number(),
          name: z.string().min(1),
          open: z.boolean(),
          opening_at_formatted: z.string().nullish(),
          closing_at_formatted: z.string().nullish(),
          runs: z.array(RunSchema),
        }),
      )
      .min(1),
  }),
});

type AltaData = z.infer<typeof AltaDataSchema>;

/** The `window.Alta` object, validated. Fails loudly when the page stops embedding it. */
export function readAltaData($: CheerioAPI): AltaData {
  const script = $("script")
    .toArray()
    .map((el) => $(el).html() ?? "")
    .find((text) => text.includes(MARKER));
  if (!script) throw new Error(`${SLUG}: the status page no longer embeds ${MARKER.trim()}`);
  const json = script
    .slice(script.indexOf(MARKER) + MARKER.length)
    .trim()
    .replace(/;$/, "");
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch (err) {
    throw new Error(`${SLUG}: ${MARKER.trim()} is not JSON: ${(err as Error).message}`);
  }
  const checked = AltaDataSchema.safeParse(data);
  if (!checked.success) throw new AdapterValidationError(SLUG, "upstream", checked.error);
  return checked.data;
}

const cm = (value: string | null | undefined) =>
  value === null || value === undefined ? undefined : inchesToCm(Number(value));

const blank = (value: string | null | undefined) => value?.trim() || undefined;

export const alta = defineAdapter({
  slug: SLUG,
  source: { url: "https://www.alta.com/lift-terrain-status", format: "html" },
  parse($) {
    const data = readAltaData($);

    const lifts: ParsedLift[] = data.liftStatus.lifts.map((lift) => {
      const open = blank(lift.opening_at_formatted);
      const close = blank(lift.closing_at_formatted);
      return {
        sourceId: String(lift.id),
        name: lift.name.trim(),
        status: lift.open ? "open" : "closed",
        hours: open && close ? `${open} - ${close}` : undefined,
      };
    });

    // Runs are listed under every lift that serves them; each keeps the first lift as its zone.
    const seen = new Set<number>();
    const trails: ParsedTrail[] = data.liftStatus.lifts.flatMap((lift) =>
      lift.runs.flatMap((run) => {
        if (seen.has(run.id)) return [];
        seen.add(run.id);
        return [
          {
            sourceId: String(run.id),
            name: run.name.trim(),
            status: toTrailStatus(run.status),
            raw: run.status,
            zone: lift.name.trim(),
            difficulty: toDifficulty(run.difficulty),
            groomed: run.groomed === true,
          },
        ];
      }),
    );

    const isOpen = (item: { status: string }) =>
      item.status === "open" || item.status === "groomed";
    const { conditions } = data;
    return {
      lifts,
      trails,
      snow: {
        new24h: cm(conditions.last24),
        baseDepth: cm(conditions.base_depth),
        seasonTotal: cm(conditions.year_to_date),
        openLifts: lifts.filter(isOpen).length,
        totalLifts: lifts.length,
        openTrails: trails.filter(isOpen).length,
        totalTrails: trails.length,
        observedAt: localTimeToIso(conditions.dated_at, "America/Denver"),
      },
    };
  },
});
