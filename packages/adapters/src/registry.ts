import type { ResortAdapter } from "./define.ts";
import { alta } from "./resorts/alta.ts";
import { arapahoeBasin } from "./resorts/arapahoe-basin.ts";
import { aspenHighlands } from "./resorts/aspen-highlands.ts";
import { aspenMountain } from "./resorts/aspen-mountain.ts";
import { bigSky } from "./resorts/big-sky.ts";
import { buttermilk } from "./resorts/buttermilk.ts";
import { copperMountain } from "./resorts/copper-mountain.ts";
import { crystalMountain } from "./resorts/crystal-mountain.ts";
import { deerValley } from "./resorts/deer-valley.ts";
import { eldora } from "./resorts/eldora.ts";
import { jacksonHole } from "./resorts/jackson-hole.ts";
import { mammothMountain } from "./resorts/mammoth-mountain.ts";
import { palisadesTahoe } from "./resorts/palisades-tahoe.ts";
import { snowbird } from "./resorts/snowbird.ts";
import { snowmass } from "./resorts/snowmass.ts";
import { solitude } from "./resorts/solitude.ts";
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
  aspenMountain,
  aspenHighlands,
  buttermilk,
  snowmass,
  palisadesTahoe,
  mammothMountain,
  bigSky,
  jacksonHole,
  alta,
  snowbird,
  deerValley,
  solitude,
  crystalMountain,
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
