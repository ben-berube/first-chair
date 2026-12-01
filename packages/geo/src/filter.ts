import type { BBox, Feature, PolygonalGeometry } from "./geojson.ts";
import {
  bboxContains,
  bboxOf,
  bufferBBox,
  distanceKm,
  isPolygonal,
  pointInPolygonal,
  positions,
} from "./geometry.ts";
import type { ResortMatch } from "./match.ts";
import type {
  LiftFeature,
  LiftProperties,
  RunFeature,
  RunProperties,
  SkiAreaFeature,
  SkiAreaProperties,
  SkiAreaRef,
} from "./openskidata/types.ts";

/** Run uses kept by default: lift-served skiing, terrain parks, and the skiways between them. */
export const DOWNHILL_USES = ["downhill", "snow_park", "connection"] as const;

/** Features with no ski area link are kept when they come this close to a matched area polygon. */
export const FALLBACK_BUFFER_KM = 0.2;

export type UseFilter = readonly string[] | "all";

export function keepRun(
  run: Pick<RunProperties, "uses">,
  uses: UseFilter = DOWNHILL_USES,
): boolean {
  return uses === "all" || run.uses.some((u) => uses.includes(u));
}

type Fallback = { slug: string; bbox: BBox; polygons: PolygonalGeometry[] };

export type FeatureRouter = (feature: Feature<{ skiAreas: SkiAreaRef[] }>) => string[];

/**
 * Assigns a run or lift to resorts: by the OpenSkiData ski area link when present, otherwise
 * when any vertex falls inside, or within `bufferKm` of, a matched ski area polygon.
 */
export function createRouter(
  matches: readonly ResortMatch[],
  skiAreas: ReadonlyMap<string, SkiAreaFeature>,
  bufferKm = FALLBACK_BUFFER_KM,
): FeatureRouter {
  const byAreaId = new Map<string, string[]>();
  const fallbacks: Fallback[] = [];
  for (const m of matches) {
    const polygons: PolygonalGeometry[] = [];
    for (const a of m.areas) {
      byAreaId.set(a.id, [...(byAreaId.get(a.id) ?? []), m.slug]);
      const geometry = skiAreas.get(a.id)?.geometry;
      if (geometry && isPolygonal(geometry)) polygons.push(geometry);
    }
    const bbox = bboxOf(polygons);
    if (bbox) fallbacks.push({ slug: m.slug, bbox: bufferBBox(bbox, bufferKm), polygons });
  }

  return (feature) => {
    const linked = feature.properties.skiAreas;
    if (linked.length > 0) {
      const slugs = new Set<string>();
      for (const ref of linked) for (const s of byAreaId.get(ref.properties.id) ?? []) slugs.add(s);
      return [...slugs];
    }
    const slugs: string[] = [];
    for (const fb of fallbacks) {
      for (const p of positions(feature.geometry)) {
        if (!bboxContains(fb.bbox, p)) continue;
        const hit = fb.polygons.some(
          (poly) => pointInPolygonal(p, poly) || distanceKm(p, poly) <= bufferKm,
        );
        if (hit) {
          slugs.push(fb.slug);
          break;
        }
      }
    }
    return slugs;
  };
}

function skiAreaIds(refs: SkiAreaRef[]): string[] {
  return refs.map((r) => r.properties.id);
}

/** `Omit` that keeps the named keys of a type with an index signature; plain `Omit` collapses them into it. */
type OmitKnown<T, K extends PropertyKey> = { [P in keyof T as P extends K ? never : P]: T[P] };

export type SlimRunProperties = OmitKnown<RunProperties, "skiAreas" | "places" | "viewportHint"> & {
  skiAreaIds: string[];
};
export type SlimLiftProperties = OmitKnown<
  LiftProperties,
  "skiAreas" | "places" | "viewportHint"
> & {
  skiAreaIds: string[];
};
export type SlimSkiAreaProperties = Omit<SkiAreaProperties, "places" | "viewportHint">;

function withoutBulk<P extends { places?: unknown; viewportHint?: unknown }>(
  p: P,
): OmitKnown<P, "places" | "viewportHint"> {
  const out = { ...p };
  delete out.places;
  delete out.viewportHint;
  return out;
}

/** Drops bulky fields the app doesn't use: place names, viewport hints, embedded area polygons. */
export function slimRun(f: RunFeature): Feature<SlimRunProperties> {
  const { skiAreas, ...rest } = f.properties;
  const properties = { ...withoutBulk(rest), skiAreaIds: skiAreaIds(skiAreas) };
  return { type: "Feature", geometry: f.geometry, properties };
}

export function slimLift(f: LiftFeature): Feature<SlimLiftProperties> {
  const { skiAreas, ...rest } = f.properties;
  const properties = { ...withoutBulk(rest), skiAreaIds: skiAreaIds(skiAreas) };
  return { type: "Feature", geometry: f.geometry, properties };
}

export function slimSkiArea(f: SkiAreaFeature): Feature<SlimSkiAreaProperties> {
  return { type: "Feature", geometry: f.geometry, properties: withoutBulk(f.properties) };
}
