import { z } from "zod";

import { defineAdapter } from "../define.ts";
import { toDifficulty, toLiftStatus, toTrailStatus } from "../normalize.ts";

// A template, not a real resort: the shape mirrors the JSON a typical resort status page fetches.
// Copy this file to src/resorts/<slug>.ts and change the URL, schema, and mapping.

const inches = z.number().nonnegative();

const FeedSchema = z.object({
  generatedAt: z.iso.datetime({ offset: true }),
  lifts: z.array(
    z.object({
      id: z.union([z.string(), z.number()]),
      name: z.string(),
      status: z.string(),
      waitTime: z.number().nullish(),
      hours: z.string().nullish(),
    }),
  ),
  trails: z.array(
    z.object({
      id: z.union([z.string(), z.number()]),
      name: z.string(),
      status: z.string(),
      level: z.string().nullish(),
      groomed: z.boolean().nullish(),
    }),
  ),
  snow: z
    .object({
      overnightIn: inches.nullish(),
      past48In: inches.nullish(),
      past7DaysIn: inches.nullish(),
      baseIn: inches.nullish(),
      seasonIn: inches.nullish(),
      surface: z.string().nullish(),
    })
    .nullish(),
});

const cm = (value: number | null | undefined) =>
  value === null || value === undefined ? undefined : Math.round(value * 2.54 * 10) / 10;

export const exampleJsonAdapter = defineAdapter({
  slug: "example-json",
  source: { url: "https://status.example.com/api/v1/lifts-trails.json", format: "json" },
  schema: FeedSchema,
  parse(feed) {
    const lifts = feed.lifts.map((lift) => ({
      sourceId: String(lift.id),
      name: lift.name,
      status: toLiftStatus(lift.status),
      waitMinutes: lift.waitTime ?? undefined,
      hours: lift.hours ?? undefined,
    }));
    const trails = feed.trails.map((trail) => ({
      sourceId: String(trail.id),
      name: trail.name,
      status: toTrailStatus(trail.status),
      difficulty: toDifficulty(trail.level),
      groomed: trail.groomed ?? undefined,
    }));
    const open = (items: { status: string }[]) =>
      items.filter((i) => i.status === "open" || i.status === "groomed").length;

    return {
      observedAt: feed.generatedAt,
      lifts,
      trails,
      snow: feed.snow && {
        new24h: cm(feed.snow.overnightIn),
        new48h: cm(feed.snow.past48In),
        new7d: cm(feed.snow.past7DaysIn),
        baseDepth: cm(feed.snow.baseIn),
        seasonTotal: cm(feed.snow.seasonIn),
        surface: feed.snow.surface ?? undefined,
        openLifts: open(lifts),
        totalLifts: lifts.length,
        openTrails: open(trails),
        totalTrails: trails.length,
      },
    };
  },
});
