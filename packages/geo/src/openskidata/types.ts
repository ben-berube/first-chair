// The subset of the OpenSkiData GeoJSON format (formatVersion 16) the ingest reads.
// https://github.com/russellporter/openskidata-format
import type { Feature, Geometry } from "../geojson.ts";

export type Source = { type: "openstreetmap" | "skimap.org"; id: string | number };

export type Activity = "downhill" | "nordic" | (string & {});

export type RunUse =
  "downhill" | "nordic" | "skitour" | "snow_park" | "connection" | "sled" | "hike" | (string & {});

export type RunDifficulty =
  "novice" | "easy" | "intermediate" | "advanced" | "expert" | "freeride" | "extreme";

export type SkiAreaStatistics = {
  runs?: {
    byActivity?: Record<
      string,
      { byDifficulty?: Record<string, { count?: number; lengthInKm?: number }> }
    >;
    minElevation?: number | null;
    maxElevation?: number | null;
  };
  lifts?: {
    byType?: Record<string, { count?: number; lengthInKm?: number }>;
    minElevation?: number | null;
    maxElevation?: number | null;
  };
  minElevation?: number | null;
  maxElevation?: number | null;
};

export type SkiAreaProperties = {
  type: "skiArea";
  id: string;
  name: string | null;
  activities: Activity[];
  status: string | null;
  sources: Source[];
  wikidataID?: string | null;
  websites?: string[];
  statistics?: SkiAreaStatistics | null;
  runConvention?: string;
  places?: unknown;
  viewportHint?: unknown;
};

/** Ski area reference embedded in run and lift features. Lifts embed the full area polygon. */
export type SkiAreaRef = {
  type: "Feature";
  properties: { id: string; name?: string | null; activities?: Activity[] };
  geometry?: Geometry;
};

export type RunProperties = {
  type: "run";
  id: string;
  name: string | null;
  ref: string | null;
  uses: RunUse[];
  difficulty: RunDifficulty | null;
  difficultyConvention?: string | null;
  grooming?: string | null;
  gladed?: boolean | null;
  lit?: boolean | null;
  oneway?: boolean | null;
  patrolled?: boolean | null;
  snowmaking?: boolean | null;
  status?: string | null;
  sources: Source[];
  skiAreas: SkiAreaRef[];
  elevationProfile?: { heights: number[]; resolution: number } | null;
  places?: unknown;
  viewportHint?: unknown;
  [key: string]: unknown;
};

export type LiftProperties = {
  type: "lift";
  id: string;
  name: string | null;
  ref: string | null;
  liftType: string | null;
  status?: string | null;
  capacity?: number | null;
  duration?: number | null;
  detachable?: boolean | null;
  bubble?: boolean | null;
  occupancy?: number | null;
  sources: Source[];
  skiAreas: SkiAreaRef[];
  places?: unknown;
  viewportHint?: unknown;
  [key: string]: unknown;
};

export type SkiAreaFeature = Feature<SkiAreaProperties>;
export type RunFeature = Feature<RunProperties>;
export type LiftFeature = Feature<LiftProperties>;
