import { describe, expect, it } from "vitest";

import { createSnowModel, interpolateByElevation, SNOW_WINDOW_HOURS } from "./snow.ts";
import { syntheticStormSeries } from "./testing.ts";

const HOUR_MS = 60 * 60 * 1000;
const t0 = Date.parse("2026-12-01T00:00:00Z");
const at = (h: number) => t0 + h * HOUR_MS;

/** `cm` falling in each listed hour (hour index -> cm), zero elsewhere, over `length` hours from t0. */
const series = (cm: Record<number, number | null>, length = 240) =>
  Array.from({ length }, (_, i) => ({ ts: new Date(at(i + 1)), snowfallCm: cm[i] ?? 0 }));

describe("interpolateByElevation", () => {
  const stops = [
    { elevationM: 3000, depthCm: 10 },
    { elevationM: 3400, depthCm: 20 },
    { elevationM: 3800, depthCm: 40 },
  ];

  it("is linear between stops and flat beyond them", () => {
    expect(interpolateByElevation(stops, 3000)).toBe(10);
    expect(interpolateByElevation(stops, 3200)).toBe(15);
    expect(interpolateByElevation(stops, 3600)).toBe(30);
    expect(interpolateByElevation(stops, 2000)).toBe(10);
    expect(interpolateByElevation(stops, 4500)).toBe(40);
    expect(interpolateByElevation([], 3000)).toBe(0);
  });
});

describe("createSnowModel", () => {
  const model = createSnowModel([
    { point: "summit", elevationM: 3800, hours: series({ 10: 4, 11: 6 }) },
    { point: "base", elevationM: 3000, hours: series({ 10: 1, 11: 1 }) },
    { point: "mid", elevationM: 3400, hours: series({ 10: 2, 11: 3, 20: null }) },
  ]);

  it("orders points by elevation", () => {
    expect(model.points.map((p) => p.point)).toEqual(["base", "mid", "summit"]);
  });

  it("accumulates each hour over the hour it fell in, so playback grows smoothly", () => {
    // Hour index 10 is the hour ending at t0 + 11h.
    expect(model.accumulationAt("summit", at(10))).toBe(0);
    expect(model.accumulationAt("summit", at(10.5))).toBeCloseTo(2);
    expect(model.accumulationAt("summit", at(11))).toBeCloseTo(4);
    expect(model.accumulationAt("summit", at(11.5))).toBeCloseTo(7);
    expect(model.accumulationAt("summit", at(12))).toBeCloseTo(10);
    expect(model.accumulationAt("summit", at(100))).toBeCloseTo(10);
  });

  it("drops snow that fell more than 7 days before t", () => {
    const melt = at(12 + SNOW_WINDOW_HOURS);
    expect(model.accumulationAt("summit", melt - HOUR_MS)).toBeCloseTo(6);
    expect(model.accumulationAt("summit", melt)).toBeCloseTo(0);
  });

  it("interpolates depth by elevation between base, mid, and summit", () => {
    const t = at(30);
    expect(model.profileAt(t)).toEqual([
      { elevationM: 3000, depthCm: 2 },
      { elevationM: 3400, depthCm: 5 },
      { elevationM: 3800, depthCm: 10 },
    ]);
    expect(model.depthAt(3200, t)).toBeCloseTo(3.5);
    expect(model.depthAt(3600, t)).toBeCloseTo(7.5);
    expect(model.depthAt(2500, t)).toBe(2);
    expect(model.depthAt(4000, t)).toBe(10);
  });

  it("sums snowfall between two times for the headline numbers", () => {
    expect(model.snowfallBetween("base", at(0), at(24))).toBeCloseTo(2);
    expect(model.snowfallBetween("summit", at(11), at(12))).toBeCloseTo(6);
    expect(model.snowfallBetween("summit", at(12), at(11))).toBe(0);
  });

  it("treats null snowfall and unknown points as zero", () => {
    expect(model.accumulationAt("mid", at(30))).toBeCloseTo(5);
    const empty = createSnowModel([]);
    expect(empty.depthAt(3000, at(10))).toBe(0);
    expect(empty.snowfallBetween("summit", at(0), at(10))).toBe(0);
  });

  it("whitens the summit more than the base through the synthetic storm", () => {
    const now = new Date("2026-12-02T18:20:00Z");
    const storm = createSnowModel(
      syntheticStormSeries({
        now,
        points: [
          { point: "base", elevationM: 2960 },
          { point: "mid", elevationM: 3357 },
          { point: "summit", elevationM: 3753 },
        ],
      }).map(({ point, elevationM, hours }) => ({ point, elevationM, hours })),
    );
    const before = now.getTime() - 120 * HOUR_MS;
    const after = now.getTime() - 72 * HOUR_MS;
    expect(storm.depthAt(3753, before)).toBe(0);
    expect(storm.depthAt(3753, after)).toBeGreaterThan(20);
    expect(storm.depthAt(3753, after)).toBeGreaterThan(2 * storm.depthAt(2960, after));
  });
});
