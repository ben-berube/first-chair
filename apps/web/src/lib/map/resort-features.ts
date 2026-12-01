import type {
  FeatureCollection,
  Geometry,
  Position,
  SlimLiftProperties,
  SlimRunProperties,
  SlimSkiAreaProperties,
} from "@firstchair/geo";

/** Trail-map difficulty classes. `red` only appears under the European and Japanese conventions. */
export const DIFFICULTIES = [
  "green",
  "blue",
  "red",
  "black",
  "double-black",
  "park",
  "unknown",
] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

export const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  green: "Green",
  blue: "Blue",
  red: "Red",
  black: "Black",
  "double-black": "Double black",
  park: "Terrain park",
  unknown: "Unrated",
};

export const LIFT_KINDS = ["tram", "gondola", "chair", "surface", "other"] as const;
export type LiftKind = (typeof LIFT_KINDS)[number];

export const LIFT_KIND_LABEL: Record<LiftKind, string> = {
  tram: "Tram",
  gondola: "Gondola",
  chair: "Chairlift",
  surface: "Surface lift",
  other: "Lift",
};

type Source = { type: string; id: string | number };

export type ResortRun = {
  kind: "run";
  /** The OSM source id (`way/87103625`), stable across OpenSkiData builds unlike its content hash. */
  id: string;
  name: string | null;
  difficulty: Difficulty;
  /** OpenSkiData's own rating, e.g. `advanced`. */
  rating: string | null;
  /** Lines to draw: a LineString's coordinates, or the outer rings of an area run. */
  lines: Position[][];
  /** Horizontal length along the run; null for area runs, whose outline isn't a length. */
  lengthM: number | null;
  verticalM: number | null;
  avgPitchDeg: number | null;
  maxPitchDeg: number | null;
  grooming: string | null;
  gladed: boolean;
  lit: boolean;
};

export type ResortLift = {
  kind: "lift";
  id: string;
  name: string | null;
  liftType: string | null;
  liftKind: LiftKind;
  /** People per hour. */
  capacity: number | null;
  /** Ride time in seconds. */
  durationS: number | null;
  /** Seats or cabin size. */
  occupancy: number | null;
  lines: Position[][];
  lengthM: number;
  verticalM: number | null;
  /** Bottom and top stations, falling back to the line's ends. */
  stations: Position[];
};

export type ResortFeature = ResortRun | ResortLift;

export type ResortFeatures = {
  slug: string;
  runs: ResortRun[];
  lifts: ResortLift[];
  area: FeatureCollection<SlimSkiAreaProperties> | null;
  byId: ReadonlyMap<string, ResortFeature>;
};

const EARTH_RADIUS_M = 6_371_008.8;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance between two lng/lat positions, in meters. */
export function distanceM(a: Position, b: Position): number {
  const [lng1 = 0, lat1 = 0] = a;
  const [lng2 = 0, lat2 = 0] = b;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function lineLengthM(line: readonly Position[]): number {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += distanceM(line[i - 1]!, line[i]!);
  return total;
}

/** The lines a run or lift draws as. Points have none. */
export function geometryLines(geometry: Geometry): Position[][] {
  switch (geometry.type) {
    case "LineString":
      return geometry.coordinates.length >= 2 ? [geometry.coordinates] : [];
    case "MultiLineString":
      return geometry.coordinates.filter((l) => l.length >= 2);
    case "Polygon":
      return geometry.coordinates.slice(0, 1).filter((r) => r.length >= 2);
    case "MultiPolygon":
      return geometry.coordinates.flatMap((p) => p.slice(0, 1)).filter((r) => r.length >= 2);
    case "Point":
    case "MultiPoint":
      return [];
    default: {
      const unreachable: never = geometry;
      return unreachable;
    }
  }
}

/**
 * The feature's identity across OpenSkiData builds: its lowest OpenStreetMap source id, then a Skimap.org id, and
 * only failing both the build's content hash.
 */
export function stableFeatureId(props: { id: string; sources?: readonly Source[] }): string {
  const sources = props.sources ?? [];
  const osm = sources
    .filter((s) => s.type === "openstreetmap")
    .map((s) => String(s.id))
    .sort();
  if (osm[0]) return osm[0];
  const skimap = sources.find((s) => s.type === "skimap.org");
  return skimap ? `skimap.org/${skimap.id}` : props.id;
}

/** Ids for a list of features; two that share a lowest source id fall back to all their source ids. */
function assignIds<P extends { id: string; sources?: readonly Source[] }>(
  props: readonly P[],
): string[] {
  const first = props.map(stableFeatureId);
  const counts = new Map<string, number>();
  for (const id of first) counts.set(id, (counts.get(id) ?? 0) + 1);
  const taken = new Set<string>();
  return first.map((id, i) => {
    let out = id;
    if (counts.get(id)! > 1) {
      const all = (props[i]!.sources ?? []).map(
        (s) => `${s.type === "openstreetmap" ? "" : `${s.type}/`}${s.id}`,
      );
      out = all.length > 1 ? all.sort().join("+") : id;
    }
    let n = 2;
    const base = out;
    while (taken.has(out)) out = `${base}~${n++}`;
    taken.add(out);
    return out;
  });
}

export function runDifficulty(
  props: Pick<SlimRunProperties, "uses" | "difficulty" | "difficultyConvention">,
): Difficulty {
  if (props.uses.includes("snow_park")) return "park";
  const convention = props.difficultyConvention ?? "north_america";
  const redPistes = convention === "europe" || convention === "japan";
  switch (props.difficulty) {
    case null:
    case undefined:
      return "unknown";
    case "novice":
      return "green";
    case "easy":
      return convention === "europe" ? "blue" : "green";
    case "intermediate":
      return redPistes ? "red" : "blue";
    case "advanced":
      return "black";
    case "expert":
      return redPistes ? "black" : "double-black";
    case "freeride":
    case "extreme":
      return "double-black";
    default: {
      const unreachable: never = props.difficulty;
      return unreachable;
    }
  }
}

export function liftKind(liftType: string | null): LiftKind {
  switch (liftType) {
    case "cable_car":
      return "tram";
    case "gondola":
    case "mixed_lift":
    case "funicular":
      return "gondola";
    case "chair_lift":
      return "chair";
    case "drag_lift":
    case "t-bar":
    case "j-bar":
    case "platter":
    case "rope_tow":
    case "magic_carpet":
      return "surface";
    default:
      return "other";
  }
}

function zRange(values: readonly number[]): number | null {
  if (values.length < 2) return null;
  return Math.max(...values) - Math.min(...values);
}

const zOf = (lines: Position[][]) =>
  lines.flatMap((l) => l.map((p) => p[2]).filter((z): z is number => Number.isFinite(z)));

const pitchDeg = (rise: number, run: number) => (Math.atan2(rise, run) * 180) / Math.PI;

export function normalizeRun(
  feature: { geometry: Geometry; properties: SlimRunProperties },
  id: string,
): ResortRun | null {
  const lines = geometryLines(feature.geometry);
  if (lines.length === 0) return null;
  const p = feature.properties;
  const isArea = feature.geometry.type === "Polygon" || feature.geometry.type === "MultiPolygon";
  const lengthM = isArea ? null : lines.reduce((sum, l) => sum + lineLengthM(l), 0);
  const profile = p.elevationProfile;
  const heights = profile?.heights.filter(Number.isFinite) ?? [];
  const verticalM = zRange(heights.length >= 2 ? heights : zOf(lines));

  let maxPitchDeg: number | null = null;
  if (profile && profile.resolution > 0 && heights.length >= 2) {
    let steepest = 0;
    for (let i = 1; i < heights.length; i++)
      steepest = Math.max(steepest, Math.abs(heights[i]! - heights[i - 1]!));
    maxPitchDeg = pitchDeg(steepest, profile.resolution);
  }

  return {
    kind: "run",
    id,
    name: p.name?.trim() || null,
    difficulty: runDifficulty(p),
    rating: p.difficulty ?? null,
    lines,
    lengthM,
    verticalM,
    avgPitchDeg: lengthM && verticalM !== null ? pitchDeg(verticalM, lengthM) : null,
    maxPitchDeg,
    grooming: p.grooming ?? null,
    gladed: p.gladed === true,
    lit: p.lit === true,
  };
}

function stationPositions(stations: unknown): Position[] {
  if (!Array.isArray(stations)) return [];
  const out: Position[] = [];
  for (const s of stations) {
    const g = (s as { geometry?: { type?: string; coordinates?: unknown } } | null)?.geometry;
    if (g?.type === "Point" && Array.isArray(g.coordinates) && g.coordinates.length >= 2)
      out.push(g.coordinates as Position);
  }
  return out;
}

export function normalizeLift(
  feature: { geometry: Geometry; properties: SlimLiftProperties },
  id: string,
): ResortLift | null {
  const lines = geometryLines(feature.geometry);
  if (lines.length === 0) return null;
  const p = feature.properties;
  const stations = stationPositions(p.stations);
  const first = lines[0]!;
  const last = lines[lines.length - 1]!;
  const ends = [first[0]!, last[last.length - 1]!];
  const stationZ = stations.map((s) => s[2]).filter((z): z is number => Number.isFinite(z));
  return {
    kind: "lift",
    id,
    name: p.name?.trim() || null,
    liftType: p.liftType,
    liftKind: liftKind(p.liftType),
    capacity: p.capacity ?? null,
    durationS: p.duration ?? null,
    occupancy: p.occupancy ?? null,
    lines,
    lengthM: lines.reduce((sum, l) => sum + lineLengthM(l), 0),
    verticalM: zRange(stationZ.length >= 2 ? stationZ : zOf(lines)),
    stations: stations.length >= 2 ? stations : ends,
  };
}

/** Turns a resort's OpenSkiData files into drawable, id-stable runs and lifts. */
export function buildResortFeatures(
  slug: string,
  files: {
    runs: FeatureCollection<SlimRunProperties> | null;
    lifts: FeatureCollection<SlimLiftProperties> | null;
    area: FeatureCollection<SlimSkiAreaProperties> | null;
  },
): ResortFeatures {
  const runFeatures = files.runs?.features ?? [];
  const liftFeatures = files.lifts?.features ?? [];
  const runIds = assignIds(runFeatures.map((f) => f.properties));
  const liftIds = assignIds(liftFeatures.map((f) => f.properties));
  const runs = runFeatures
    .map((f, i) => normalizeRun(f, runIds[i]!))
    .filter((r): r is ResortRun => r !== null);
  const lifts = liftFeatures
    .map((f, i) => normalizeLift(f, liftIds[i]!))
    .filter((l): l is ResortLift => l !== null);
  const byId = new Map<string, ResortFeature>();
  for (const f of [...runs, ...lifts]) byId.set(f.id, f);
  return { slug, runs, lifts, area: files.area, byId };
}

export function featureLabel(f: ResortFeature): string {
  if (f.name) return f.name;
  return f.kind === "run"
    ? `Unnamed ${DIFFICULTY_LABEL[f.difficulty].toLowerCase()} run`
    : `Unnamed ${LIFT_KIND_LABEL[f.liftKind].toLowerCase()}`;
}
