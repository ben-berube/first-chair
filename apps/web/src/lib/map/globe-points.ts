import type { Resort, Tier } from "@firstchair/resorts";

/** Core dot radius in pixels: Unlimited mountains read first, Bonus ones last. */
export const MARKER_RADIUS: Record<Tier, number> = { unlimited: 5, "seven-day": 3.5, bonus: 2.5 };

/** The headline mountain gets a labelled beacon on the globe and the landing page's call to action. */
export const HEADLINE_SLUG = "copper-mountain";

export type ResortPointProps = { slug: string; name: string; tier: Tier; radius: number };
export type ResortPoint = {
  type: "Feature";
  id: string;
  geometry: { type: "Point"; coordinates: [number, number] };
  properties: ResortPointProps;
};

/** Every resort as a GeoJSON point, smallest tier first so bigger dots draw over smaller ones. */
export function resortPoints(resorts: readonly Resort[]): {
  type: "FeatureCollection";
  features: ResortPoint[];
} {
  return {
    type: "FeatureCollection",
    features: resorts
      .map((r): ResortPoint => ({
        type: "Feature",
        id: r.slug,
        geometry: { type: "Point", coordinates: [r.center[0], r.center[1]] },
        properties: { slug: r.slug, name: r.name, tier: r.tier, radius: MARKER_RADIUS[r.tier] },
      }))
      .sort((a, b) => a.properties.radius - b.properties.radius),
  };
}
