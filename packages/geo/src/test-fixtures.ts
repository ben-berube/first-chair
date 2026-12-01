import type { Geometry, Position } from "./geojson.ts";
import type { MatchableResort } from "./match.ts";
import type {
  LiftFeature,
  RunFeature,
  SkiAreaFeature,
  SkiAreaProperties,
} from "./openskidata/types.ts";

/** A square polygon of half-width `km` around a point. */
export function square([lng, lat]: Position, km: number): Geometry {
  const dLat = km / 111.32;
  const dLng = km / (111.32 * Math.cos(((lat ?? 0) * Math.PI) / 180));
  const [x, y] = [lng ?? 0, lat ?? 0];
  return {
    type: "Polygon",
    coordinates: [
      [
        [x - dLng, y - dLat],
        [x + dLng, y - dLat],
        [x + dLng, y + dLat],
        [x - dLng, y + dLat],
        [x - dLng, y - dLat],
      ],
    ],
  };
}

/** Offsets a point by km east and north. */
export function offset([lng, lat]: Position, eastKm: number, northKm: number): Position {
  const y = lat ?? 0;
  return [(lng ?? 0) + eastKm / (111.32 * Math.cos((y * Math.PI) / 180)), y + northKm / 111.32];
}

export function skiArea(
  id: string,
  name: string | null,
  geometry: Geometry,
  extra: Partial<SkiAreaProperties> & { runs?: number } = {},
): SkiAreaFeature {
  const { runs = 10, ...props } = extra;
  return {
    type: "Feature",
    geometry,
    properties: {
      type: "skiArea",
      id,
      name,
      activities: ["downhill"],
      status: "operating",
      sources: [],
      wikidataID: null,
      statistics: {
        runs: { byActivity: { downhill: { byDifficulty: { easy: { count: runs } } } } },
      },
      places: [{ iso3166_1Alpha2: "US" }],
      viewportHint: { center: [0, 0] },
      ...props,
    },
  };
}

const ref = (area: SkiAreaFeature) => ({
  type: "Feature" as const,
  properties: { id: area.properties.id, name: area.properties.name },
  geometry: area.geometry,
});

export function run(
  id: string,
  coordinates: Position[],
  areas: SkiAreaFeature[],
  props: Partial<RunFeature["properties"]> = {},
): RunFeature {
  return {
    type: "Feature",
    geometry: { type: "LineString", coordinates },
    properties: {
      type: "run",
      id,
      name: id,
      ref: null,
      uses: ["downhill"],
      difficulty: "easy",
      sources: [],
      skiAreas: areas.map(ref),
      places: [],
      viewportHint: {},
      ...props,
    },
  };
}

export function lift(
  id: string,
  coordinates: Position[],
  areas: SkiAreaFeature[],
  props: Partial<LiftFeature["properties"]> = {},
): LiftFeature {
  return {
    type: "Feature",
    geometry: { type: "LineString", coordinates },
    properties: {
      type: "lift",
      id,
      name: id,
      ref: null,
      liftType: "chair_lift",
      sources: [],
      skiAreas: areas.map(ref),
      places: [],
      viewportHint: {},
      ...props,
    },
  };
}

export function resort(
  slug: string,
  name: string,
  center: Position,
  openSkiData: MatchableResort["openSkiData"] = { skiAreaIds: [] },
): MatchableResort {
  const [lng = 0, lat = 0] = center;
  return {
    slug,
    name,
    center: [lng, lat],
    weatherPoints: { base: [lng, lat, 2900], summit: [lng, lat, 3700] },
    openSkiData,
  };
}

export const COPPER_CENTER: Position = [-106.15843, 39.47799];
