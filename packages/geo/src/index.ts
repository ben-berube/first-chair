// Browser-safe exports. The Node-only ingest lives in src/node and scripts/.
export const PACKAGE_NAME = "@firstchair/geo";

export { OPENSKIDATA_ATTRIBUTION } from "./attribution.ts";
export * from "./manifest.ts";
export * from "./names.ts";
export * from "./feature-id.ts";
export * from "./feature-match.ts";
export type { ResortSummary } from "./summary.ts";
export type { SlimLiftProperties, SlimRunProperties, SlimSkiAreaProperties } from "./filter.ts";
export type { BBox, Feature, FeatureCollection, Geometry, Position } from "./geojson.ts";
export type { RunDifficulty } from "./openskidata/types.ts";
