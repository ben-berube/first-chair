// A synthetic resort the size of Copper Mountain, for timing the planner without OpenSkiData. It is not Copper's
// layout: lifts are spread across a north-facing mountain between Copper's base and summit elevations, and runs
// wander down from lift tops to lower lift bottoms with a vertex every 20 m and an elevation profile every 25 m, as
// OpenSkiData maps them. The default is heavier than Copper's own map (28 lifts, about 160 named trails): 28 lifts
// and 320 runs, a tenth of them area runs.
import type { PlannerLift, PlannerRun, Position, ResortContext, RunDifficulty } from "../types.ts";

const CENTER = { lng: -106.15843, lat: 39.47799 };
const M_PER_DEG_LAT = 110_574;
const M_PER_DEG_LNG = 111_320 * Math.cos((CENTER.lat * Math.PI) / 180);
const BASE_Y = 2300;
const SUMMIT_Y = -700;
const BASE_Z = 2960;
const SUMMIT_Z = 3753;
const VERTEX_STEP_M = 20;
const PROFILE_STEP_M = 25;

type P = { x: number; y: number };

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const elevation = ({ x, y }: P) =>
  BASE_Z +
  (SUMMIT_Z - BASE_Z) * Math.min(1, Math.max(0, (BASE_Y - y) / (BASE_Y - SUMMIT_Y))) +
  25 * Math.sin(x / 300);

const lngLat = (p: P): Position => [
  CENTER.lng + p.x / M_PER_DEG_LNG,
  CENTER.lat + p.y / M_PER_DEG_LAT,
  Math.round(elevation(p) * 10) / 10,
];

const OSD_RATING: Record<RunDifficulty, string | null> = {
  green: "easy",
  blue: "intermediate",
  red: "intermediate",
  black: "advanced",
  "double-black": "expert",
  park: "intermediate",
  unknown: null,
};

export type SyntheticResort = {
  resort: ResortContext;
  runs: PlannerRun[];
  lifts: PlannerLift[];
  /** The same features as OpenSkiData GeoJSON with the slim properties the geo ingest publishes. */
  geo: { runs: GeoCollection; lifts: GeoCollection };
};

type GeoCollection = {
  type: "FeatureCollection";
  features: {
    type: "Feature";
    geometry: { type: string; coordinates: unknown };
    properties: Record<string, unknown>;
  }[];
};

export function syntheticCopper(
  opts: {
    runs?: number;
    seed?: number;
    /** Ids and names to give the first lifts and runs, e.g. Copper's real ones from the adapter fixture. */
    liftIds?: readonly { id: string; name: string | null }[];
    runIds?: readonly { id: string; name: string | null }[];
  } = {},
): SyntheticResort {
  const rand = mulberry32(opts.seed ?? 27);
  const between = (lo: number, hi: number) => lo + rand() * (hi - lo);
  const liftCount = Math.max(28, opts.liftIds?.length ?? 0);
  const runCount = opts.runs ?? 320;

  const liftGeo: { id: string; name: string | null; bottom: P; top: P }[] = [];
  for (let i = 0; i < liftCount; i++) {
    const x = -2400 + i * (4800 / liftCount) + between(-60, 60);
    const atBase = i % 3 === 0;
    const bottom = { x, y: atBase ? BASE_Y - between(0, 200) : BASE_Y - between(400, 1800) };
    const top = { x: x + between(-300, 300), y: Math.max(SUMMIT_Y, bottom.y - between(900, 2000)) };
    const given = opts.liftIds?.[i];
    liftGeo.push({
      id: given?.id ?? `way/7${String(i).padStart(7, "0")}`,
      name: given?.name ?? `Lift ${i + 1}`,
      bottom,
      top,
    });
  }

  const runGeo: {
    id: string;
    name: string | null;
    difficulty: RunDifficulty;
    path: P[];
    area: boolean;
    gladed: boolean;
    grooming: string | null;
  }[] = [];
  for (let j = 0; j < runCount; j++) {
    const from = liftGeo[j % liftGeo.length]!;
    const top = { x: from.top.x + between(-120, 120), y: from.top.y + between(0, 120) };
    const lower = liftGeo
      .filter((l) => l.bottom.y > top.y + 500 && Math.abs(l.bottom.x - top.x) < 1500)
      .sort((a, b) => Math.abs(a.bottom.x - top.x) - Math.abs(b.bottom.x - top.x));
    const target = lower[Math.floor(rand() * Math.min(3, lower.length))]?.bottom ?? {
      x: top.x,
      y: BASE_Y,
    };
    const end = { x: target.x + between(-50, 50), y: target.y - between(0, 50) };
    const length = Math.hypot(end.x - top.x, end.y - top.y);
    const n = Math.max(2, Math.ceil(length / VERTEX_STEP_M));
    const wander = between(20, 90);
    const waves = between(1, 4);
    const nx = -(end.y - top.y) / length;
    const ny = (end.x - top.x) / length;
    const path: P[] = [];
    for (let k = 0; k <= n; k++) {
      const f = k / n;
      const side = wander * Math.sin(f * Math.PI * waves) * Math.sin(f * Math.PI);
      path.push({
        x: top.x + f * (end.x - top.x) + side * nx,
        y: top.y + f * (end.y - top.y) + side * ny,
      });
    }
    const roll = rand();
    const difficulty: RunDifficulty =
      j % 160 === 7
        ? "park"
        : roll < 0.2
          ? "green"
          : roll < 0.6
            ? "blue"
            : roll < 0.9
              ? "black"
              : "double-black";
    const gladed = difficulty !== "park" && rand() < 0.2;
    const given = opts.runIds?.[j];
    runGeo.push({
      id: given?.id ?? `way/8${String(j).padStart(7, "0")}`,
      name: given ? given.name : `Run ${j + 1}`,
      difficulty,
      path,
      area: j % 10 === 3,
      gladed,
      grooming:
        !gladed && (difficulty === "green" || difficulty === "blue") && rand() < 0.7
          ? "classic"
          : null,
    });
  }

  const profileOf = (path: readonly P[]) => {
    const heights: number[] = [];
    let carried = 0;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!;
      const b = path[i]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      for (let d = carried; d < len; d += PROFILE_STEP_M) {
        const f = d / len;
        heights.push(Math.round(elevation({ x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y) })));
      }
      carried = (carried - len) % PROFILE_STEP_M;
      if (carried < 0) carried += PROFILE_STEP_M;
    }
    return { heights, resolution: PROFILE_STEP_M };
  };

  /** An area run: the path widened 80 m either side, as a closed ring. */
  const ringOf = (path: readonly P[]): P[] => {
    const coarse = path.filter((_, i) => i % 2 === 0);
    const offset = (side: number) =>
      coarse.map((p, i) => {
        const q = coarse[Math.min(i + 1, coarse.length - 1)]!;
        const r = coarse[Math.max(i - 1, 0)]!;
        const len = Math.hypot(q.x - r.x, q.y - r.y) || 1;
        return {
          x: p.x - (side * 80 * (q.y - r.y)) / len,
          y: p.y + (side * 80 * (q.x - r.x)) / len,
        };
      });
    const left = offset(1);
    return [...left, ...offset(-1).reverse(), left[0]!];
  };

  const runs: PlannerRun[] = [];
  const runFeatures: GeoCollection["features"] = [];
  for (const r of runGeo) {
    const coords = (r.area ? ringOf(r.path) : r.path).map(lngLat);
    const profile = r.area ? null : profileOf(r.path);
    runs.push({
      id: r.id,
      name: r.name,
      difficulty: r.difficulty,
      lines: [coords],
      isArea: r.area,
      elevationProfile: profile,
      gladed: r.gladed,
      grooming: r.grooming,
    });
    runFeatures.push({
      type: "Feature",
      geometry: r.area
        ? { type: "Polygon", coordinates: [coords] }
        : { type: "LineString", coordinates: coords },
      properties: {
        type: "run",
        id: `synthetic-${r.id}`,
        name: r.name,
        ref: null,
        uses: r.difficulty === "park" ? ["snow_park"] : ["downhill"],
        difficulty: OSD_RATING[r.difficulty],
        difficultyConvention: "north_america",
        grooming: r.grooming,
        gladed: r.gladed,
        lit: false,
        oneway: true,
        status: "operating",
        sources: [{ type: "openstreetmap", id: r.id }],
        skiAreaIds: ["synthetic-copper"],
        elevationProfile: profile,
      },
    });
  }

  const lifts: PlannerLift[] = [];
  const liftFeatures: GeoCollection["features"] = [];
  for (const l of liftGeo) {
    const stations = [lngLat(l.bottom), lngLat(l.top)];
    const lengthM = Math.hypot(l.top.x - l.bottom.x, l.top.y - l.bottom.y);
    const durationS = Math.round(lengthM / 4.5);
    lifts.push({ id: l.id, name: l.name, stations, lines: [stations], durationS, lengthM });
    liftFeatures.push({
      type: "Feature",
      geometry: { type: "LineString", coordinates: stations },
      properties: {
        type: "lift",
        id: `synthetic-${l.id}`,
        name: l.name,
        ref: null,
        liftType: "chair_lift",
        status: "operating",
        capacity: 2400,
        duration: durationS,
        occupancy: 4,
        detachable: true,
        bubble: false,
        sources: [{ type: "openstreetmap", id: l.id }],
        skiAreaIds: ["synthetic-copper"],
        stations: stations.map((coordinates) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates },
        })),
      },
    });
  }

  return {
    resort: {
      slug: "copper-mountain",
      lat: CENTER.lat,
      lng: CENTER.lng,
      timezone: "America/Denver",
      base: lngLat({ x: 300, y: BASE_Y }),
    },
    runs,
    lifts,
    geo: {
      runs: { type: "FeatureCollection", features: runFeatures },
      lifts: { type: "FeatureCollection", features: liftFeatures },
    },
  };
}
