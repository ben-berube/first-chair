import type { BBox, Feature, Geometry, Position } from "./geojson.ts";
import { bboxOf, haversineKm, positions } from "./geometry.ts";

export type ResortSummary = {
  slug: string;
  build: string;
  skiAreas: { id: string; name: string | null }[];
  runs: { total: number; byDifficulty: Record<string, number>; lengthKm: number };
  lifts: { total: number; byType: Record<string, number>; lengthKm: number };
  /** Meters, from the elevation OpenSkiData adds to run and lift coordinates. */
  elevation: { min: number | null; max: number | null; vertical: number | null };
  bbox: BBox | null;
};

type RunLike = Feature<{ difficulty?: string | null }>;
type LiftLike = Feature<{ liftType?: string | null }>;

function lineKm(g: Geometry): number {
  const lines: Position[][] =
    g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
  let km = 0;
  for (const line of lines)
    for (let i = 1; i < line.length; i++) km += haversineKm(line[i - 1]!, line[i]!);
  return km;
}

function tally<T>(items: readonly T[], key: (item: T) => string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) counts[key(item)] = (counts[key(item)] ?? 0) + 1;
  return Object.fromEntries(Object.entries(counts).sort(([, a], [, b]) => b - a));
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function summarizeResort(input: {
  slug: string;
  build: string;
  skiAreas: readonly Feature<{ id: string; name: string | null }>[];
  runs: readonly RunLike[];
  lifts: readonly LiftLike[];
}): ResortSummary {
  const { runs, lifts } = input;
  let min = Infinity;
  let max = -Infinity;
  for (const f of [...runs, ...lifts]) {
    for (const p of positions(f.geometry)) {
      const z = p[2];
      if (z === undefined || !Number.isFinite(z)) continue;
      if (z < min) min = z;
      if (z > max) max = z;
    }
  }
  const hasElevation = Number.isFinite(min) && Number.isFinite(max);
  const bbox = bboxOf([...input.skiAreas, ...runs, ...lifts].map((f) => f.geometry));
  return {
    slug: input.slug,
    build: input.build,
    skiAreas: input.skiAreas.map((a) => ({ id: a.properties.id, name: a.properties.name })),
    runs: {
      total: runs.length,
      byDifficulty: tally(runs, (r) => r.properties.difficulty ?? "unknown"),
      lengthKm: round1(runs.reduce((km, r) => km + lineKm(r.geometry), 0)),
    },
    lifts: {
      total: lifts.length,
      byType: tally(lifts, (l) => l.properties.liftType ?? "unknown"),
      lengthKm: round1(lifts.reduce((km, l) => km + lineKm(l.geometry), 0)),
    },
    elevation: {
      min: hasElevation ? Math.round(min) : null,
      max: hasElevation ? Math.round(max) : null,
      vertical: hasElevation ? Math.round(max - min) : null,
    },
    bbox: bbox ? (bbox.map((n) => Math.round(n * 1e5) / 1e5) as BBox) : null,
  };
}
