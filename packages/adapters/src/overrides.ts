import { NameOverridesSchema, NO_OVERRIDES, type NameOverrides } from "@firstchair/geo";

import arapahoeBasin from "../overrides/arapahoe-basin.json" with { type: "json" };
import copperMountain from "../overrides/copper-mountain.json" with { type: "json" };
import steamboat from "../overrides/steamboat.json" with { type: "json" };

/**
 * Hand-checked feed-to-OpenStreetMap joins, by resort slug. Each file maps a feed `sourceId` to
 * the feature ids it covers, and an empty list says the item has no feature. Resorts without a
 * file match on names alone.
 */
const FILES: Record<string, unknown> = {
  "arapahoe-basin": arapahoeBasin,
  "copper-mountain": copperMountain,
  steamboat,
};

const parsed = new Map<string, NameOverrides>();

export function overridesFor(slug: string): NameOverrides {
  const cached = parsed.get(slug);
  if (cached) return cached;
  const file = FILES[slug];
  const overrides = file === undefined ? NO_OVERRIDES : NameOverridesSchema.parse(file);
  parsed.set(slug, overrides);
  return overrides;
}

export const OVERRIDE_SLUGS = Object.keys(FILES).sort();
