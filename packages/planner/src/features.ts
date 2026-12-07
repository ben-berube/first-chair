import {
  bearing,
  boxOf,
  distance,
  lineLength,
  resample,
  type Box,
  type Projection,
  type XY,
} from "./geometry.ts";
import type { Ability, PlannerLift, PlannerRun, RunDifficulty } from "./types.ts";
import { LIFT_SPEED_MPS } from "./weights.ts";

/** Difficulty as a level the rider's ability is compared with. Unrated runs count as black, so nobody is surprised. */
export const RUN_LEVEL: Record<RunDifficulty, number> = {
  green: 1,
  blue: 2,
  red: 2,
  park: 2,
  black: 3,
  unknown: 3,
  "double-black": 4,
};

export const ABILITY_LEVEL: Record<Ability, number> = { green: 1, blue: 2, black: 3, expert: 4 };

export type Grooming = "groomed" | "ungroomed" | "unknown";

/** A run's static features, worked out once per resort geometry. */
export type RunFeatures = {
  id: string;
  name: string | null;
  difficulty: RunDifficulty;
  level: number;
  /** Projected lines, with elevations where the run has them. */
  path: XY[][];
  isArea: boolean;
  box: Box;
  top: XY;
  bottom: XY;
  /** Mean elevation along the run, meters. Null when it is mapped without elevations. */
  meanElevationM: number | null;
  /** The direction the slope faces, clockwise from north. Null when it can't be told. */
  aspectDeg: number | null;
  pitchDeg: number | null;
  lengthM: number | null;
  gladed: boolean;
  /** From the OSM grooming tag; the live feed's "groomed" overrides it for the day. */
  grooming: Grooming;
  park: boolean;
};

export type LiftFeatures = {
  id: string;
  name: string | null;
  bottom: XY;
  top: XY;
  rideS: number;
};

const UNGROOMED = new Set(["mogul", "backcountry", "no", "none"]);
const GROOMED = new Set(["classic", "skating", "classic+skating", "scooter"]);

export function groomingOf(tag: string | null | undefined, gladed: boolean): Grooming {
  const values = (tag ?? "")
    .toLowerCase()
    .split(/[;,]/)
    .map((v) => v.trim())
    .filter(Boolean);
  if (values.some((v) => UNGROOMED.has(v))) return "ungroomed";
  if (values.some((v) => GROOMED.has(v))) return "groomed";
  return gladed ? "ungroomed" : "unknown";
}

const withZ = (line: readonly XY[]) => line.filter((p) => p.z !== null).length;

/** The run's lines, with the elevation profile laid along them when the vertices carry no elevations. */
function elevatedPath(run: PlannerRun, project: Projection): XY[][] {
  const lines = run.lines.map((l) => l.map(project)).filter((l) => l.length > 0);
  const profile = run.elevationProfile;
  const heights = profile?.heights.filter(Number.isFinite) ?? [];
  const mapped = lines.reduce((n, l) => n + withZ(l), 0);
  if (mapped >= 2 || !profile || profile.resolution <= 0 || heights.length < 2 || run.isArea)
    return lines;
  const samples = resample(lines.flat(), profile.resolution, heights.length);
  return [samples.map((p, i) => ({ ...p, z: heights[i]! }))];
}

/** Downhill direction weighted by the drop along each segment, so a traverse at the top doesn't set the aspect. */
function lineAspect(path: readonly XY[][]): number | null {
  let east = 0;
  let north = 0;
  let drop = 0;
  for (const line of path) {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!;
      const b = line[i]!;
      if (a.z === null || b.z === null || a.z === b.z) continue;
      const [hi, lo] = a.z > b.z ? [a, b] : [b, a];
      const len = distance(hi, lo);
      if (len === 0) continue;
      const dz = hi.z! - lo.z!;
      east += ((lo.x - hi.x) / len) * dz;
      north += ((lo.y - hi.y) / len) * dz;
      drop += dz;
    }
  }
  if (drop < 5 || Math.hypot(east, north) < 1e-6) return null;
  return bearing({ x: 0, y: 0, z: null }, { x: east, y: north, z: null });
}

/** Fall line of the plane that best fits an area's outline: the way water would run off it. */
function planeAspect(points: readonly XY[]): number | null {
  const ps = points.filter((p) => p.z !== null);
  if (ps.length < 3) return null;
  const n = ps.length;
  const mx = ps.reduce((s, p) => s + p.x, 0) / n;
  const my = ps.reduce((s, p) => s + p.y, 0) / n;
  const mz = ps.reduce((s, p) => s + p.z!, 0) / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  let sxz = 0;
  let syz = 0;
  for (const p of ps) {
    const dx = p.x - mx;
    const dy = p.y - my;
    const dz = p.z! - mz;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
    sxz += dx * dz;
    syz += dy * dz;
  }
  const det = sxx * syy - sxy * sxy;
  if (Math.abs(det) < 1e-9) return null;
  const a = (sxz * syy - syz * sxy) / det;
  const b = (syz * sxx - sxz * sxy) / det;
  if (Math.hypot(a, b) < 1e-4) return null;
  return bearing({ x: 0, y: 0, z: null }, { x: -a, y: -b, z: null });
}

function centroid(points: readonly XY[]): XY {
  const n = Math.max(1, points.length);
  return {
    x: points.reduce((s, p) => s + p.x, 0) / n,
    y: points.reduce((s, p) => s + p.y, 0) / n,
    z: null,
  };
}

export function runFeatures(run: PlannerRun, project: Projection): RunFeatures | null {
  const path = elevatedPath(run, project);
  const all = path.flat();
  if (all.length === 0) return null;
  const zs = all.map((p) => p.z).filter((z): z is number => z !== null);
  const isArea = run.isArea === true;

  let top: XY;
  let bottom: XY;
  if (isArea) {
    if (zs.length >= 2) {
      top = all.reduce((hi, p) => (p.z !== null && (hi.z === null || p.z > hi.z) ? p : hi));
      bottom = all.reduce((lo, p) => (p.z !== null && (lo.z === null || p.z < lo.z) ? p : lo));
    } else {
      top = bottom = centroid(all);
    }
  } else {
    const first = path[0]![0]!;
    const lastLine = path[path.length - 1]!;
    const last = lastLine[lastLine.length - 1]!;
    // OSM maps pistes downhill, so without elevations the first point is the top.
    [top, bottom] =
      first.z !== null && last.z !== null && last.z > first.z ? [last, first] : [first, last];
  }

  const lengthM = run.lengthM ?? (isArea ? null : path.reduce((s, l) => s + lineLength(l), 0));
  const verticalM = zs.length >= 2 ? Math.max(...zs) - Math.min(...zs) : null;
  const pitchDeg =
    run.avgPitchDeg ??
    (lengthM && verticalM !== null ? (Math.atan2(verticalM, lengthM) * 180) / Math.PI : null);

  let aspectDeg = isArea ? planeAspect(all) : lineAspect(path);
  if (aspectDeg === null && !isArea && distance(top, bottom) > 50) aspectDeg = bearing(top, bottom);

  const gladed = run.gladed === true;
  return {
    id: run.id,
    name: run.name,
    difficulty: run.difficulty,
    level: RUN_LEVEL[run.difficulty],
    path,
    isArea,
    box: boxOf(all),
    top,
    bottom,
    meanElevationM: zs.length ? zs.reduce((s, z) => s + z, 0) / zs.length : null,
    aspectDeg,
    pitchDeg,
    lengthM,
    gladed,
    grooming: groomingOf(run.grooming, gladed),
    park: run.difficulty === "park",
  };
}

export function liftFeatures(lift: PlannerLift, project: Projection): LiftFeatures | null {
  const stations = lift.stations.map(project);
  const lines = lift.lines.map((l) => l.map(project)).filter((l) => l.length > 0);
  const ends = lines.length
    ? [lines[0]![0]!, lines[lines.length - 1]![lines[lines.length - 1]!.length - 1]!]
    : [];
  const pts = stations.length >= 2 ? stations : ends;
  if (pts.length < 2) return null;
  const known = pts.filter((p) => p.z !== null);
  // Lifts are mapped uphill, so without elevations the first station is the bottom.
  const bottom = known.length >= 2 ? known.reduce((lo, p) => (p.z! < lo.z! ? p : lo)) : pts[0]!;
  const top =
    known.length >= 2 ? known.reduce((hi, p) => (p.z! > hi.z! ? p : hi)) : pts[pts.length - 1]!;
  const lengthM =
    lift.lengthM ??
    (lines.length ? lines.reduce((s, l) => s + lineLength(l), 0) : distance(bottom, top));
  return {
    id: lift.id,
    name: lift.name,
    bottom,
    top,
    rideS: lift.durationS && lift.durationS > 0 ? lift.durationS : lengthM / LIFT_SPEED_MPS,
  };
}
