import { describe, expect, it } from "vitest";

import {
  densify,
  drapeLine,
  drapeScene,
  LABEL_CLEARANCE_M,
  LIFT_CLEARANCE_M,
  midpoint,
  RUN_CLEARANCE_M,
  type Vec3,
} from "./drape";
import { distanceM, type ResortFeatures, type ResortLift, type ResortRun } from "./resort-features";

describe("densify", () => {
  it("splits long segments, keeps original vertices, and interpolates heights", () => {
    const line = [
      [-106, 39.48, 3000],
      [-106, 39.481, 3100],
    ];
    const out = densify(line, 20);
    expect(out).toHaveLength(7);
    expect(out[0]).toEqual(line[0]);
    expect(out[6]).toEqual(line[1]);
    for (let i = 1; i < out.length; i++)
      expect(distanceM(out[i - 1]!, out[i]!)).toBeLessThanOrEqual(20);
    expect(out[3]![2]).toBeCloseTo(3050);
  });

  it("leaves short lines and 2D points alone", () => {
    const line = [
      [0, 0],
      [0, 0.0001],
    ];
    expect(densify(line, 20)).toEqual(line);
    expect(densify([[0, 0]], 20)).toEqual([[0, 0]]);
  });
});

describe("drapeLine", () => {
  it("puts vertices above the sampled ground", () => {
    expect(drapeLine([[1, 2, 3000]], () => 4500, 4, 1.5)).toEqual([[1, 2, 4504]]);
  });

  it("falls back to the exaggerated source height where the terrain has no data", () => {
    expect(drapeLine([[1, 2, 3000]], () => null, 4, 1.5)).toEqual([[1, 2, 4504]]);
    expect(drapeLine([[1, 2, 3000]], () => 0, 4, 1)).toEqual([[1, 2, 3004]]);
    expect(drapeLine([[1, 2]], () => null, 4, 1)).toEqual([[1, 2, 4]]);
  });
});

describe("midpoint", () => {
  it("walks half the line's length", () => {
    const line: Vec3[] = [
      [0, 0, 0],
      [0, 0.001, 100],
      [0, 0.003, 300],
    ];
    const [lng, lat, z] = midpoint(line);
    expect(lng).toBe(0);
    expect(lat).toBeCloseTo(0.0015);
    expect(z).toBeCloseTo(150);
    expect(midpoint([[1, 2, 3]])).toEqual([1, 2, 3]);
  });
});

describe("drapeScene", () => {
  const run: ResortRun = {
    kind: "run",
    id: "way/1",
    name: "Main Vein",
    difficulty: "blue",
    rating: "intermediate",
    lines: [
      [
        [0, 0, 100],
        [0, 0.001, 200],
      ],
    ],
    lengthM: 111,
    verticalM: 100,
    avgPitchDeg: 42,
    maxPitchDeg: null,
    grooming: null,
    gladed: false,
    lit: false,
  };
  const lift: ResortLift = {
    kind: "lift",
    id: "way/2",
    name: "Super Bee",
    liftType: "chair_lift",
    liftKind: "chair",
    capacity: 3000,
    durationS: 480,
    occupancy: 6,
    lines: [
      [
        [0.01, 0, 100],
        [0.01, 0.01, 1100],
      ],
    ],
    lengthM: 1112,
    verticalM: 1000,
    stations: [
      [0.01, 0, 100],
      [0.01, 0.01, 1100],
    ],
  };
  const features: ResortFeatures = {
    slug: "copper-mountain",
    runs: [run, { ...run, id: "way/3", name: null }],
    lifts: [lift],
    area: null,
    byId: new Map(),
  };

  it("drapes runs densified, lifts at their nodes, and a station per end", () => {
    const scene = drapeScene(features, () => 1000, 1);
    expect(scene.slug).toBe("copper-mountain");
    expect(scene.runs).toHaveLength(2);
    expect(scene.runs[0]!.path.length).toBeGreaterThan(2);
    expect(scene.runs[0]!.path.every((p) => p[2] === 1000 + RUN_CLEARANCE_M)).toBe(true);
    expect(scene.lifts[0]!.path).toEqual([
      [0.01, 0, 1000 + LIFT_CLEARANCE_M],
      [0.01, 0.01, 1000 + LIFT_CLEARANCE_M],
    ]);
    expect(scene.stations.map((s) => s.position[2])).toEqual([1002, 1002]);
  });

  it("marks the lowest station the bottom and the highest the top, whichever way the lift is mapped", () => {
    const downhill = { ...lift, stations: [...lift.stations].reverse() };
    for (const l of [lift, downhill]) {
      const scene = drapeScene({ ...features, lifts: [l] }, () => 1000, 1);
      const ends = Object.fromEntries(scene.stations.map((s) => [s.end, s.position[1]]));
      expect(ends).toEqual({ bottom: 0, top: 0.01 });
    }
  });

  it("labels only named features, lifts ranked above every run", () => {
    const scene = drapeScene(features, () => 1000, 1);
    expect(scene.labels.map((l) => l.text)).toEqual(["Main Vein", "Super Bee"]);
    const [runLabel, liftLabel] = scene.labels;
    expect(runLabel!.position[2]).toBe(1000 + LABEL_CLEARANCE_M);
    expect(liftLabel!.priority).toBeGreaterThan(runLabel!.priority);
    expect(liftLabel!.priority).toBeGreaterThanOrEqual(1000);
  });
});
