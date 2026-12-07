import { describe, expect, it } from "vitest";

import { groomingOf } from "./features.ts";
import { buildResortGraph } from "./graph.ts";
import {
  FIXTURE_LIFTS,
  FIXTURE_RESORT,
  FIXTURE_RUNS,
  LIFT,
  RUN,
  densify,
  run,
  toLngLat,
} from "./testing/index.ts";
import type { PlannerRun } from "./types.ts";

const graph = buildResortGraph(FIXTURE_RESORT, FIXTURE_RUNS, FIXTURE_LIFTS);
const feature = (id: string) => {
  const r = graph.runById.get(id);
  if (!r) throw new Error(`no run ${id}`);
  return r;
};
const near = (deg: number | null, target: number, tolerance = 10) => {
  expect(deg).not.toBeNull();
  const diff = Math.abs(((deg! - target + 540) % 360) - 180);
  expect(diff).toBeLessThan(tolerance);
};

describe("run features", () => {
  it("reads the aspect of line runs from their fall line", () => {
    near(feature(RUN.northGlades).aspectDeg, 0);
    near(feature(RUN.morningGlory).aspectDeg, 90, 15);
    near(feature(RUN.afternoonDelight).aspectDeg, 270, 15);
    near(feature(RUN.sunshineGroomer).aspectDeg, 160, 15);
  });

  it("fits a plane to an area run's outline for its aspect", () => {
    const bowl = feature(RUN.summitBowl);
    expect(bowl.isArea).toBe(true);
    near(bowl.aspectDeg, 0, 15);
    expect(bowl.top.z).toBe(3690);
    expect(bowl.meanElevationM).toBeGreaterThan(3400);
  });

  it("lays the elevation profile along a run mapped without elevations", () => {
    const corners = densify([
      [0, 0, 0],
      [0, 1000, 0],
    ]).map(([x, y]) => toLngLat([x, y, 0]).slice(0, 2));
    const flat: PlannerRun = {
      id: "run/profile-only",
      name: "Profile Only",
      difficulty: "blue",
      lines: [corners],
      // Heights every 100 m, dropping to the north.
      elevationProfile: {
        heights: Array.from({ length: 11 }, (_, i) => 3300 - 30 * i),
        resolution: 100,
      },
    };
    const g = buildResortGraph(FIXTURE_RESORT, [flat], []);
    const f = g.runById.get(flat.id)!;
    near(f.aspectDeg, 0, 5);
    expect(f.top.z).toBe(3300);
    expect(f.meanElevationM).toBeCloseTo(3150, 0);
    expect(f.pitchDeg).toBeCloseTo((Math.atan2(300, 1000) * 180) / Math.PI, 0);
  });

  it("treats a run drawn without any elevation as mapped downhill", () => {
    const line = [toLngLat([0, 0, 0]).slice(0, 2), toLngLat([0, 800, 0]).slice(0, 2)];
    const g = buildResortGraph(
      FIXTURE_RESORT,
      [{ id: "r", name: null, difficulty: "green", lines: [line] }],
      [],
    );
    const f = g.runById.get("r")!;
    near(f.aspectDeg, 0, 1);
    expect(f.meanElevationM).toBeNull();
    expect(f.pitchDeg).toBeNull();
  });

  it("flags gladed runs and reads grooming from the OSM tag", () => {
    expect(feature(RUN.northGlades).gladed).toBe(true);
    expect(feature(RUN.northGlades).grooming).toBe("ungroomed");
    expect(feature(RUN.mainStreet).grooming).toBe("groomed");
    expect(groomingOf("classic;skating", false)).toBe("groomed");
    expect(groomingOf("mogul", false)).toBe("ungroomed");
    expect(groomingOf(null, false)).toBe("unknown");
    expect(groomingOf(null, true)).toBe("ungroomed");
  });
});

describe("lift-run graph", () => {
  it("serves each run from the nearest lift whose top is at or above the run's top", () => {
    expect(graph.servingLift.get(RUN.summitBowl)).toBe(LIFT.peakChair);
    expect(graph.servingLift.get(RUN.northGlades)).toBe(LIFT.baseExpress);
    expect(graph.servingLift.get(RUN.sunshineGroomer)).toBe(LIFT.sunnySide);
    expect(graph.servingLift.get(RUN.ridgeRoad)).toBe(LIFT.sunnySide);
    expect(graph.servingLift.get(RUN.bunnyLane)).toBe(LIFT.carpet);
  });

  it("serves a run that starts partway down another from the parent's lift", () => {
    expect(graph.servingLift.get(RUN.eastReturn)).toBe(LIFT.baseExpress);
    expect(graph.branches.get(RUN.morningGlory)).toContain(RUN.eastReturn);
  });

  it("links runs to the lifts they end at, and lifts to the lifts at their top", () => {
    expect(graph.feeds.get(RUN.northGlades)).toContain(LIFT.baseExpress);
    expect(graph.feeds.get(RUN.ridgeRoad)).toEqual([LIFT.peakChair]);
    expect(graph.feeds.get(RUN.morningGlory)).toEqual([]);
    expect(graph.flowsInto.get(RUN.morningGlory)).toEqual([RUN.eastReturn]);
    expect(graph.transfers.get(LIFT.baseExpress)).toEqual([LIFT.peakChair]);
  });

  it("finds the base lifts and every lift riders can get to", () => {
    expect([...graph.baseLifts].sort()).toEqual([LIFT.baseExpress, LIFT.carpet].sort());
    expect([...graph.reachableLifts].sort()).toEqual(Object.values(LIFT).sort());
  });

  it("leaves a run no lift reaches unserved", () => {
    const stray = run("run/stray", "Stray", "blue", [
      [5000, 5000, 3200],
      [5000, 6000, 2900],
    ]);
    const g = buildResortGraph(FIXTURE_RESORT, [...FIXTURE_RUNS, stray], FIXTURE_LIFTS);
    expect(g.servingLift.get(stray.id)).toBeNull();
  });
});
