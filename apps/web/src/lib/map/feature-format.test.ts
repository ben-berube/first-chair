import { describe, expect, it } from "vitest";

import {
  detailStats,
  formatCapacity,
  formatDuration,
  formatLength,
  hoverStats,
  liftTypeLabel,
  osmUrl,
} from "./feature-format";
import type { ResortLift, ResortRun } from "./resort-features";
import { LIFT_WIDTH, liftDash, runHalo } from "./feature-style";

const run: ResortRun = {
  kind: "run",
  id: "way/1",
  name: "Andy's Encore",
  difficulty: "black",
  rating: "advanced",
  lines: [],
  lengthM: 1234,
  verticalM: 310.4,
  avgPitchDeg: 14.4,
  maxPitchDeg: 31.6,
  grooming: "classic+skating",
  gladed: true,
  lit: false,
};

const lift: ResortLift = {
  kind: "lift",
  id: "way/48031627",
  name: "American Eagle",
  liftType: "mixed_lift",
  liftKind: "gondola",
  capacity: 3400,
  durationS: 372,
  occupancy: 8,
  lines: [],
  lengthM: 1780,
  verticalM: 445,
  stations: [],
};

describe("formatters", () => {
  it("formats lengths, ride times, and capacity", () => {
    expect(formatLength(812.4)).toBe("812 m");
    expect(formatLength(1234)).toBe("1.2 km");
    expect(formatLength(12_340)).toBe("12 km");
    expect(formatDuration(372)).toBe("6:12");
    expect(formatDuration(65)).toBe("1:05");
    expect(formatCapacity(3400)).toBe("3,400/h");
  });
});

describe("liftTypeLabel", () => {
  it("names lifts by kind and size", () => {
    expect(liftTypeLabel(lift)).toBe("Gondola and chairs");
    expect(
      liftTypeLabel({ ...lift, liftType: "chair_lift", liftKind: "chair", occupancy: 6 }),
    ).toBe("Chairlift · 6 seats");
    expect(liftTypeLabel({ ...lift, liftType: "gondola", occupancy: 10 })).toBe(
      "Gondola · 10 per cabin",
    );
    expect(liftTypeLabel({ ...lift, liftType: "t-bar", liftKind: "surface" })).toBe(
      "Surface lift · T-bar",
    );
    expect(
      liftTypeLabel({ ...lift, liftType: "cable_car", liftKind: "tram", occupancy: null }),
    ).toBe("Tram");
  });
});

describe("stats", () => {
  it("shows length, vertical, and pitch on hover for runs", () => {
    expect(hoverStats(run)).toEqual([
      { label: "Length", value: "1.2 km" },
      { label: "Vertical", value: "310 m" },
      { label: "Avg pitch", value: "14°" },
    ]);
  });

  it("shows capacity and ride time on hover for lifts", () => {
    expect(hoverStats(lift)).toEqual([
      { label: "Capacity", value: "3,400/h" },
      { label: "Ride", value: "6:12" },
    ]);
  });

  it("adds detail to the pinned card", () => {
    expect(detailStats(run).slice(3)).toEqual([
      { label: "Max pitch", value: "32°" },
      { label: "Grooming", value: "Classic, skating" },
      { label: "Terrain", value: "Gladed" },
    ]);
    expect(detailStats(lift).slice(2)).toEqual([
      { label: "Length", value: "1.8 km" },
      { label: "Vertical", value: "445 m" },
    ]);
  });

  it("skips stats the data doesn't have", () => {
    expect(hoverStats({ ...run, lengthM: null, verticalM: null, avgPitchDeg: null })).toEqual([]);
  });
});

describe("osmUrl", () => {
  it("links OSM ids and nothing else", () => {
    expect(osmUrl(lift)).toBe("https://www.openstreetmap.org/way/48031627");
    expect(osmUrl({ ...lift, id: "skimap.org/12" })).toBeNull();
  });
});

describe("feature style", () => {
  it("gives dark runs a light halo and light runs a dark one", () => {
    expect(runHalo("double-black")[0]).toBe(255);
    expect(runHalo("green")[0]).toBeLessThan(50);
  });

  it("draws gondolas and trams heavier than chairs, and dashes surface lifts", () => {
    expect(LIFT_WIDTH.tram).toBeGreaterThan(LIFT_WIDTH.chair);
    expect(LIFT_WIDTH.gondola).toBeGreaterThan(LIFT_WIDTH.chair);
    expect(liftDash("surface")).toEqual([3, 2]);
    expect(liftDash("chair")).toEqual([0, 0]);
  });
});
