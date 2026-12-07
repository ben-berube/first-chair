import type { SnowPointInput } from "@firstchair/weather/snow";

import type { ResortGraph } from "./graph.ts";

/** `base`, `mid`, or `summit`. */
export type PointName = SnowPointInput["point"];

/** `[lng, lat]` or `[lng, lat, elevationM]`, as in GeoJSON. */
export type Position = readonly number[];

export type Ability = "green" | "blue" | "black" | "expert";

/** Trail-map classes, as the map draws them. `red` only appears under the European and Japanese conventions. */
export type RunDifficulty =
  "green" | "blue" | "red" | "black" | "double-black" | "park" | "unknown";

export type LiftStatus = "open" | "closed" | "hold" | "scheduled" | "unknown";
export type RunStatus = "open" | "closed" | "groomed" | "unknown";

/** A run's geometry and OpenStreetMap tags. Nothing in it changes during the day. */
export type PlannerRun = {
  id: string;
  name: string | null;
  difficulty: RunDifficulty;
  /** Line runs in mapped order; area runs (glades, bowls) as their outer rings. */
  lines: readonly (readonly Position[])[];
  isArea?: boolean;
  /** OpenSkiData's heights every `resolution` meters along the line, for lines mapped without elevations. */
  elevationProfile?: { heights: readonly number[]; resolution: number } | null;
  lengthM?: number | null;
  avgPitchDeg?: number | null;
  /** OSM `piste:grooming`: classic, skating, mogul, backcountry… */
  grooming?: string | null;
  gladed?: boolean;
};

export type PlannerLift = {
  id: string;
  name: string | null;
  /** Bottom and top stations, or the line's ends. */
  stations: readonly Position[];
  lines: readonly (readonly Position[])[];
  /** Ride time, seconds. */
  durationS?: number | null;
  lengthM?: number | null;
};

/** What the status feed says right now, keyed by feature id. Missing ids are unknown. */
export type PlannerStatus = {
  lifts: Readonly<Record<string, LiftStatus>>;
  runs: Readonly<Record<string, { status: RunStatus; groomed?: boolean }>>;
};

export type WeatherHourInput = {
  /** The hour's timestamp. Snowfall is what fell in the hour ending here; the rest are values at it. */
  ts: Date | number | string;
  snowfallCm: number | null;
  temperatureC: number | null;
  windSpeedKmh: number | null;
  windGustsKmh: number | null;
  /** Where the wind blows from, clockwise from north. */
  windDirectionDeg: number | null;
  cloudCoverPct: number | null;
  weatherCode: number | null;
};

export type WeatherPointInput = {
  point: PointName;
  elevationM: number;
  hours: readonly WeatherHourInput[];
};

export type ResortContext = {
  slug: string;
  lat: number;
  lng: number;
  timezone: string;
  /** The main base area: `[lng, lat, elevationM]`. */
  base: Position;
};

export type RiderPrefs = {
  groomers: boolean;
  trees: boolean;
  steeps: boolean;
  park: boolean;
  avoidCrowds: boolean;
};

export type RiderProfile = {
  ability: Ability;
  prefs: RiderPrefs;
  startTime: Date | number | string;
  /** How long to ski, hours. */
  hours: number;
};

export type PlanInput = {
  resort: ResortContext;
  runs: readonly PlannerRun[];
  lifts: readonly PlannerLift[];
  status: PlannerStatus;
  weather: readonly WeatherPointInput[];
  rider: RiderProfile;
  /** Reuse a graph built earlier from the same runs and lifts: it depends on geometry alone, not on status. */
  graph?: ResortGraph;
};
