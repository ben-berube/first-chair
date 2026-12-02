import type { Position } from "@firstchair/geo";

import {
  distanceM,
  type ResortFeature,
  type ResortFeatures,
  type ResortLift,
  type ResortRun,
} from "./resort-features";

/** Ground elevation in meters, terrain exaggeration included, or null where none is known. */
export type ElevationSampler = (lng: number, lat: number) => number | null;

export type Vec3 = [number, number, number];

/** Runs are resampled this finely so a path follows the terrain between its OSM nodes instead of cutting through. */
export const RUN_STEP_M = 20;
/** Meters above the ground: enough to clear the terrain mesh, not enough to read as floating. */
export const RUN_CLEARANCE_M = 4;
/** Lifts ride on towers; drawn this high above the ground at every OSM node. */
export const LIFT_CLEARANCE_M = 14;
export const LABEL_CLEARANCE_M = 40;

/** Inserts points so no segment is longer than `maxStepM`. Keeps every original vertex. */
export function densify(line: readonly Position[], maxStepM: number): Position[] {
  if (line.length < 2 || maxStepM <= 0) return line.slice();
  const out: Position[] = [line[0]!];
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const steps = Math.ceil(distanceM(a, b) / maxStepM);
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const za = a[2];
      const zb = b[2];
      const p: Position = [a[0]! + (b[0]! - a[0]!) * t, a[1]! + (b[1]! - a[1]!) * t];
      if (za !== undefined && zb !== undefined) p.push(za + (zb - za) * t);
      out.push(p);
    }
    out.push(b);
  }
  return out;
}

/**
 * Places each vertex `clearanceM` above the sampled ground. Where the terrain has no data yet, the source's own
 * elevation (scaled by the exaggeration) stands in, then 0.
 */
export function drapeLine(
  line: readonly Position[],
  sample: ElevationSampler,
  clearanceM: number,
  exaggeration: number,
): Vec3[] {
  return line.map((p) => {
    const lng = p[0]!;
    const lat = p[1]!;
    const ground = sample(lng, lat);
    const z = ground !== null && ground !== 0 ? ground : (p[2] ?? 0) * exaggeration;
    return [lng, lat, z + clearanceM];
  });
}

/** One drawable path, pointing back at the feature it belongs to for picking. */
export type DrapedPath<F extends ResortFeature = ResortFeature> = { feature: F; path: Vec3[] };
/** A lift station. `end` is by elevation: the lowest station is the bottom, the highest the top. */
export type DrapedPoint = { feature: ResortLift; position: Vec3; end: "bottom" | "mid" | "top" };
export type DrapedLabel = {
  feature: ResortFeature;
  text: string;
  position: Vec3;
  priority: number;
};

export type DrapedScene = {
  slug: string;
  runs: DrapedPath<ResortRun>[];
  lifts: DrapedPath<ResortLift>[];
  stations: DrapedPoint[];
  labels: DrapedLabel[];
};

/** The point halfway along a line. */
export function midpoint(line: readonly Vec3[]): Vec3 {
  if (line.length === 1) return line[0]!;
  const total = line.reduce((sum, p, i) => (i === 0 ? 0 : sum + distanceM(line[i - 1]!, p)), 0);
  let walked = 0;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const d = distanceM(a, b);
    if (walked + d >= total / 2) {
      const t = d === 0 ? 0 : (total / 2 - walked) / d;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    }
    walked += d;
  }
  return line[line.length - 1]!;
}

const longest = (paths: Vec3[][]) =>
  paths.reduce((best, p) => (p.length > best.length ? p : best), paths[0] ?? []);

/** Runs and lifts with every vertex on the terrain as it is drawn now. Cheap enough to rerun as tiles load. */
export function drapeScene(
  features: ResortFeatures,
  sample: ElevationSampler,
  exaggeration: number,
): DrapedScene {
  const runs: DrapedPath<ResortRun>[] = [];
  const lifts: DrapedPath<ResortLift>[] = [];
  const stations: DrapedPoint[] = [];
  const labels: DrapedLabel[] = [];

  for (const run of features.runs) {
    const paths = run.lines.map((l) =>
      drapeLine(densify(l, RUN_STEP_M), sample, RUN_CLEARANCE_M, exaggeration),
    );
    for (const path of paths) runs.push({ feature: run, path });
    if (run.name) {
      const [lng, lat, z] = midpoint(longest(paths));
      labels.push({
        feature: run,
        text: run.name,
        position: [lng, lat, z - RUN_CLEARANCE_M + LABEL_CLEARANCE_M],
        priority: Math.min(999, Math.round((run.lengthM ?? 0) / 10)),
      });
    }
  }

  for (const lift of features.lifts) {
    const paths = lift.lines.map((l) => drapeLine(l, sample, LIFT_CLEARANCE_M, exaggeration));
    for (const path of paths) lifts.push({ feature: lift, path });
    const placed = lift.stations.map((s) => drapeLine([s], sample, 2, exaggeration)[0]!);
    // The source elevations rank stations even where the terrain under them hasn't loaded yet.
    const z = lift.stations.map((s, i) => s[2] ?? placed[i]![2]);
    const bottom = z.indexOf(Math.min(...z));
    const top = z.lastIndexOf(Math.max(...z));
    placed.forEach((position, i) => {
      const end = i === top && i !== bottom ? "top" : i === bottom ? "bottom" : "mid";
      stations.push({ feature: lift, position, end });
    });
    if (lift.name) {
      const [lng, lat, z] = midpoint(longest(paths));
      labels.push({
        feature: lift,
        text: lift.name,
        position: [lng, lat, z - LIFT_CLEARANCE_M + LABEL_CLEARANCE_M],
        priority: 1000 + Math.round(lift.lengthM / 10),
      });
    }
  }

  return { slug: features.slug, runs, lifts, stations, labels };
}
