export type Position = number[];

export type Geometry =
  | { type: "Point"; coordinates: Position }
  | { type: "MultiPoint"; coordinates: Position[] }
  | { type: "LineString"; coordinates: Position[] }
  | { type: "MultiLineString"; coordinates: Position[][] }
  | { type: "Polygon"; coordinates: Position[][] }
  | { type: "MultiPolygon"; coordinates: Position[][][] };

export type PolygonalGeometry = Extract<Geometry, { type: "Polygon" | "MultiPolygon" }>;

export type Feature<P> = { type: "Feature"; geometry: Geometry; properties: P };

export type FeatureCollection<P> = { type: "FeatureCollection"; features: Feature<P>[] };

/** [west, south, east, north] in degrees. */
export type BBox = [number, number, number, number];

export function featureCollection<P>(features: Feature<P>[]): FeatureCollection<P> {
  return { type: "FeatureCollection", features };
}
