import { overridesFor, type StatusResult } from "@firstchair/adapters";
import {
  featureIndex,
  matchCoverage,
  matchStatus,
  type FeatureIndex,
  type StatusMatches,
} from "@firstchair/geo";

import { createGeoLoader, geoManifestUrl, type GeoLoader } from "@/lib/map/resort-geo";

/** A resort's OpenSkiData lifts and runs, or null when no geo build is published for it. */
export type FeatureIndexSource = (slug: string) => Promise<FeatureIndex | null>;

/**
 * Reads lifts and runs through the map's geo loader. Make one per cron run: the loader caches the
 * manifest for its lifetime, and a warm function would otherwise keep matching an old build.
 */
export function featureIndexSource(
  loader: GeoLoader = createGeoLoader(geoManifestUrl()),
): FeatureIndexSource {
  return async (slug) => {
    const [lifts, runs] = await Promise.all([
      loader.file(slug, "lifts"),
      loader.file(slug, "runs"),
    ]);
    if (!lifts && !runs) return null;
    return featureIndex({ lifts, runs });
  };
}

/** Joins a fetch's lifts and trails to OpenSkiData features. Null when the resort has no geo data. */
export async function matchResult(
  slug: string,
  result: StatusResult,
  source: FeatureIndexSource,
): Promise<StatusMatches | null> {
  const index = await source(slug);
  if (!index) return null;
  const matches = matchStatus(result, index, overridesFor(slug));
  const coverage = (kind: keyof StatusMatches) => {
    const { matched, total } = matchCoverage(matches[kind]);
    return { matched, total };
  };
  console.log(
    JSON.stringify({
      event: "feature_match",
      adapter: slug,
      lifts: coverage("lifts"),
      trails: coverage("trails"),
    }),
  );
  return matches;
}
