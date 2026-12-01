"use client";

import { useEffect, useState } from "react";

import { buildResortFeatures, type ResortFeatures } from "./resort-features";
import { geoLoader, type GeoLoader } from "./resort-geo";

export type ResortFeaturesState =
  | { status: "loading"; features: null }
  | { status: "ready"; features: ResortFeatures }
  /** No manifest, no entry for this resort, or a failed fetch: the terrain still renders on its own. */
  | { status: "unavailable"; features: null };

/** Loads a resort's runs, lifts, and outline once per slug and keeps them for the session. */
export function createFeatureCache(loader: () => GeoLoader) {
  const cache = new Map<string, Promise<ResortFeatures | null>>();
  return (slug: string): Promise<ResortFeatures | null> => {
    let p = cache.get(slug);
    if (!p) {
      const l = loader();
      p = Promise.all([l.file(slug, "runs"), l.file(slug, "lifts"), l.file(slug, "area")])
        .then(([runs, lifts, area]) =>
          runs || lifts ? buildResortFeatures(slug, { runs, lifts, area }) : null,
        )
        .catch(() => null);
      cache.set(slug, p);
    }
    return p;
  };
}

export const loadResortFeatures = createFeatureCache(geoLoader);

/**
 * The resort's runs and lifts, keyed by stable OSM ids. Status, the planner, and Jarvis's `highlight` read features
 * through this, so every consumer shares one load.
 */
export function useResortFeatures(slug: string | undefined): ResortFeaturesState {
  const [loaded, setLoaded] = useState<{ slug: string; features: ResortFeatures | null } | null>(
    null,
  );
  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    void loadResortFeatures(slug).then((features) => {
      if (!cancelled) setLoaded({ slug, features });
    });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (!slug) return { status: "unavailable", features: null };
  if (loaded?.slug !== slug) return { status: "loading", features: null };
  return loaded.features
    ? { status: "ready", features: loaded.features }
    : { status: "unavailable", features: null };
}
