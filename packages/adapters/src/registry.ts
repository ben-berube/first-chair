import type { ResortAdapter } from "./define.ts";
import { arapahoeBasin } from "./resorts/arapahoe-basin.ts";
import { copperMountain } from "./resorts/copper-mountain.ts";
import { eldora } from "./resorts/eldora.ts";
import { steamboat } from "./resorts/steamboat.ts";
import { winterPark } from "./resorts/winter-park.ts";

/**
 * Every live adapter the `status` cron job runs. To add a resort, write `src/resorts/<slug>.ts`
 * with `defineAdapter`, record a fixture with `pnpm adapters:record <slug>`, and list it here.
 */
export const ADAPTERS: readonly ResortAdapter[] = [
  copperMountain,
  winterPark,
  steamboat,
  arapahoeBasin,
  eldora,
];

const bySlug = new Map(ADAPTERS.map((adapter) => [adapter.slug, adapter]));

/** Placeholder for resorts with no adapter yet, so every resort answers with the same shape. */
export function nullAdapter(slug: string): ResortAdapter {
  return {
    slug,
    coverage: "none",
    fetchStatus: async () => ({ lifts: [], trails: [] }),
  };
}

export function hasAdapter(slug: string): boolean {
  return bySlug.has(slug);
}

/** The registered adapter for `slug`, or the null adapter. */
export function getAdapter(slug: string): ResortAdapter {
  return bySlug.get(slug) ?? nullAdapter(slug);
}
