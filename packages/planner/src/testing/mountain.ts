// A made-up mountain for the planner's evals, laid out in meters east (x) and north (y) of an origin near Copper so
// the sun and time zone are Colorado's. Base area to the north at 2,900 m, summit to the south at 3,700 m:
//
//   Peak Chair (upper, serves Summit Bowl, a north-facing bowl)        summit, y = 0
//   Sunny Side Lift (serves the south-facing Sunshine Groomer and South Glades, and Ridge Road back north to the
//                    Peak Chair bottom and the top of Base Express)
//   Base Express (serves North Glades, Timber Trees, Main Street, Long Green, the park, Morning Glory facing east,
//                 Afternoon Delight facing west; the last two come back on East and West Return)
//   Learning Carpet (Bunny Lane)                                       base, y = 3000
import type { PlannerLift, PlannerRun, Position, ResortContext, RunDifficulty } from "../types.ts";

const ORIGIN = { lng: -106.15, lat: 39.48 };
const M_PER_DEG_LAT = 110_574;
const M_PER_DEG_LNG = 111_320 * Math.cos((ORIGIN.lat * Math.PI) / 180);

export type Local = readonly [x: number, y: number, z: number];

export const toLngLat = ([x, y, z]: Local): Position => [
  ORIGIN.lng + x / M_PER_DEG_LNG,
  ORIGIN.lat + y / M_PER_DEG_LAT,
  z,
];

/** Straight segments between the corners, with a vertex every `step` meters, as OSM ways have. */
export function densify(corners: readonly Local[], step = 50): Local[] {
  const out: Local[] = [];
  for (let i = 1; i < corners.length; i++) {
    const a = corners[i - 1]!;
    const b = corners[i]!;
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 0; k < n; k++) {
      const f = k / n;
      out.push([a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]), a[2] + f * (b[2] - a[2])]);
    }
  }
  out.push(corners[corners.length - 1]!);
  return out;
}

export function lift(
  id: string,
  name: string,
  bottom: Local,
  top: Local,
  durationS?: number,
): PlannerLift {
  const stations = [toLngLat(bottom), toLngLat(top)];
  return { id, name, stations, lines: [stations], durationS: durationS ?? null };
}

export type RunOptions = {
  gladed?: boolean;
  grooming?: string | null;
  avgPitchDeg?: number;
  /** An area run: `corners` is its outline. */
  area?: boolean;
};

export function run(
  id: string,
  name: string,
  difficulty: RunDifficulty,
  corners: readonly Local[],
  opts: RunOptions = {},
): PlannerRun {
  return {
    id,
    name,
    difficulty,
    lines: [densify(corners).map(toLngLat)],
    isArea: opts.area === true,
    gladed: opts.gladed === true,
    grooming: opts.grooming ?? null,
    avgPitchDeg: opts.avgPitchDeg ?? null,
  };
}

export const FIXTURE_RESORT: ResortContext = {
  slug: "fixture-peak",
  lat: ORIGIN.lat,
  lng: ORIGIN.lng,
  timezone: "America/Denver",
  base: toLngLat([0, 3000, 2900]),
};

/** Feature ids, named for what they are so the evals read plainly. */
export const LIFT = {
  baseExpress: "lift/base-express",
  peakChair: "lift/peak-chair",
  sunnySide: "lift/sunny-side",
  carpet: "lift/learning-carpet",
} as const;

export const RUN = {
  summitBowl: "run/summit-bowl",
  northGlades: "run/north-glades",
  timberTrees: "run/timber-trees",
  mainStreet: "run/main-street",
  longGreen: "run/long-green",
  park: "run/terrain-park",
  morningGlory: "run/morning-glory",
  eastReturn: "run/east-return",
  afternoonDelight: "run/afternoon-delight",
  westReturn: "run/west-return",
  sunshineGroomer: "run/sunshine-groomer",
  southGlades: "run/south-glades",
  bunnyLane: "run/bunny-lane",
  ridgeRoad: "run/ridge-road",
} as const;

export const FIXTURE_LIFTS: PlannerLift[] = [
  lift(LIFT.baseExpress, "Base Express", [0, 3000, 2900], [0, 1000, 3300], 420),
  lift(LIFT.peakChair, "Peak Chair", [0, 950, 3300], [0, 0, 3700], 360),
  lift(LIFT.sunnySide, "Sunny Side Lift", [600, -1500, 3000], [120, -60, 3680], 480),
  lift(LIFT.carpet, "Learning Carpet", [150, 2990, 2902], [350, 2600, 2950], 300),
];

export const FIXTURE_RUNS: PlannerRun[] = [
  run(
    RUN.summitBowl,
    "Summit Bowl",
    "black",
    [
      [-300, 30, 3690],
      [150, 30, 3690],
      [150, 700, 3400],
      [30, 960, 3305],
      [-300, 800, 3330],
      [-300, 30, 3690],
    ],
    { area: true, avgPitchDeg: 30 },
  ),
  run(
    RUN.northGlades,
    "North Glades",
    "black",
    [
      [-150, 1000, 3290],
      [-100, 2950, 2905],
    ],
    {
      gladed: true,
      avgPitchDeg: 24,
    },
  ),
  run(
    RUN.timberTrees,
    "Timber Trees",
    "blue",
    [
      [120, 1020, 3290],
      [80, 2950, 2905],
    ],
    {
      gladed: true,
      avgPitchDeg: 18,
    },
  ),
  run(
    RUN.mainStreet,
    "Main Street",
    "blue",
    [
      [60, 1000, 3295],
      [40, 2980, 2902],
    ],
    {
      grooming: "classic",
      avgPitchDeg: 14,
    },
  ),
  run(
    RUN.longGreen,
    "Long Green",
    "green",
    [
      [200, 1000, 3290],
      [120, 2990, 2902],
    ],
    {
      grooming: "classic",
      avgPitchDeg: 9,
    },
  ),
  run(
    RUN.park,
    "Terrain Park",
    "park",
    [
      [-250, 1100, 3280],
      [-120, 2970, 2905],
    ],
    {
      grooming: "classic",
      avgPitchDeg: 12,
    },
  ),
  run(
    RUN.morningGlory,
    "Morning Glory",
    "blue",
    [
      [100, 1050, 3290],
      [1400, 1200, 2990],
    ],
    {
      grooming: "classic",
      avgPitchDeg: 16,
    },
  ),
  run(
    RUN.eastReturn,
    "East Return",
    "green",
    [
      [1400, 1200, 2990],
      [130, 2970, 2903],
    ],
    {
      grooming: "classic",
      avgPitchDeg: 5,
    },
  ),
  run(
    RUN.afternoonDelight,
    "Afternoon Delight",
    "blue",
    [
      [-100, 1050, 3290],
      [-1400, 1150, 2990],
    ],
    {
      grooming: "classic",
      avgPitchDeg: 16,
    },
  ),
  run(
    RUN.westReturn,
    "West Return",
    "green",
    [
      [-1400, 1150, 2990],
      [-130, 2970, 2903],
    ],
    {
      grooming: "classic",
      avgPitchDeg: 5,
    },
  ),
  run(
    RUN.sunshineGroomer,
    "Sunshine Groomer",
    "blue",
    [
      [150, -130, 3665],
      [580, -1450, 3005],
    ],
    {
      grooming: "classic",
      avgPitchDeg: 15,
    },
  ),
  run(
    RUN.southGlades,
    "South Glades",
    "black",
    [
      [60, -150, 3660],
      [500, -1480, 3002],
    ],
    {
      gladed: true,
      avgPitchDeg: 24,
    },
  ),
  run(
    RUN.bunnyLane,
    "Bunny Lane",
    "green",
    [
      [350, 2600, 2950],
      [80, 2995, 2902],
    ],
    {
      grooming: "classic",
      avgPitchDeg: 6,
    },
  ),
  run(
    RUN.ridgeRoad,
    "Ridge Road",
    "blue",
    [
      [160, -20, 3675],
      [250, 500, 3480],
      [60, 990, 3298],
    ],
    { grooming: "classic", avgPitchDeg: 13 },
  ),
];
