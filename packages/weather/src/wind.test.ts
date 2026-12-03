import { describe, expect, it } from "vitest";

import { orographicFactor, syntheticStormSeries } from "./testing.ts";
import {
  bandFor,
  compassPoint,
  createWindModel,
  fromDegOf,
  lerpDeg,
  windVector,
  type WindHour,
} from "./wind.ts";

const HOUR_MS = 60 * 60 * 1000;
const t0 = Date.parse("2026-12-01T00:00:00Z");
const at = (h: number) => t0 + h * HOUR_MS;

const hour = (
  h: number,
  speed: number | null,
  gust: number | null,
  from: number | null,
): WindHour => ({
  ts: new Date(at(h)).toISOString(),
  windSpeedKmh: speed,
  windGustsKmh: gust,
  windDirectionDeg: from,
});

describe("wind directions", () => {
  it("points the velocity where the wind is going", () => {
    const west = windVector(10, 270);
    expect(west.east).toBeCloseTo(10);
    expect(west.north).toBeCloseTo(0);
    const north = windVector(10, 0);
    expect(north.east).toBeCloseTo(0);
    expect(north.north).toBeCloseTo(-10);
  });

  it("round-trips a direction through its velocity", () => {
    for (const deg of [0, 45, 135, 225, 290, 359]) {
      const v = windVector(20, deg);
      expect(fromDegOf(v.east, v.north)).toBeCloseTo(deg);
    }
  });

  it("turns the short way round north", () => {
    expect(lerpDeg(350, 10, 0.5)).toBeCloseTo(0);
    expect(lerpDeg(10, 350, 0.25)).toBeCloseTo(5);
    expect(lerpDeg(250, 290, 0.5)).toBeCloseTo(270);
  });

  it("names sixteen compass points", () => {
    expect(compassPoint(0)).toBe("N");
    expect(compassPoint(359)).toBe("N");
    expect(compassPoint(290)).toBe("WNW");
    expect(compassPoint(225)).toBe("SW");
    expect(compassPoint(-90)).toBe("W");
  });
});

describe("bandFor", () => {
  const points = [
    { point: "base" as const, elevationM: 2960 },
    { point: "mid" as const, elevationM: 3357 },
    { point: "summit" as const, elevationM: 3753 },
  ];

  it("picks the nearest weather point, so bands split halfway between them", () => {
    expect(bandFor(2500, points)?.point).toBe("base");
    expect(bandFor(3150, points)?.point).toBe("base");
    expect(bandFor(3170, points)?.point).toBe("mid");
    expect(bandFor(3550, points)?.point).toBe("mid");
    expect(bandFor(3560, points)?.point).toBe("summit");
    expect(bandFor(4200, points)?.point).toBe("summit");
  });

  it("is null without points", () => {
    expect(bandFor(3000, [])).toBeNull();
  });
});

describe("createWindModel", () => {
  const model = createWindModel([
    {
      point: "summit",
      elevationM: 3750,
      hours: [hour(0, 30, 50, 350), hour(1, 40, 70, 10), hour(2, 20, null, 20)],
    },
    { point: "base", elevationM: 2960, hours: [hour(0, 10, 15, 250), hour(1, 12, 18, 250)] },
    { point: "mid", elevationM: 3350, hours: [hour(0, null, null, null)] },
  ]);

  it("keeps points with wind, lowest first", () => {
    expect(model.points.map((p) => p.point)).toEqual(["base", "summit"]);
  });

  it("is linear in time between hours, and turns direction the short way", () => {
    const s = model.at("summit", at(0.5))!;
    expect(s.speedKmh).toBeCloseTo(35);
    expect(s.gustKmh).toBeCloseTo(60);
    expect(s.fromDeg).toBeCloseTo(0);
  });

  it("holds the ends flat and treats a missing gust as the sustained speed", () => {
    expect(model.at("summit", at(-5))).toEqual({ speedKmh: 30, gustKmh: 50, fromDeg: 350 });
    expect(model.at("summit", at(9))).toEqual({ speedKmh: 20, gustKmh: 20, fromDeg: 20 });
  });

  it("answers null for a point without wind", () => {
    expect(model.at("mid", at(0))).toBeNull();
  });

  it("profiles every point with wind at a moment", () => {
    expect(model.profileAt(at(1)).map((s) => [s.point, s.gustKmh])).toEqual([
      ["base", 18],
      ["summit", 70],
    ]);
  });

  it("finds the peak over a window, including partial hours at its ends", () => {
    expect(model.peakBetween("summit", at(0), at(2))).toEqual({ speedKmh: 40, gustKmh: 70 });
    const partial = model.peakBetween("summit", at(1.5), at(2))!;
    expect(partial.speedKmh).toBeCloseTo(30);
    expect(model.peakBetween("mid", at(0), at(2))).toBeNull();
  });
});

describe("synthetic storms", () => {
  const now = new Date("2026-12-01T17:00:00Z");
  const points = [
    { point: "base" as const, elevationM: 2960 },
    { point: "mid" as const, elevationM: 3357 },
    { point: "summit" as const, elevationM: 3753 },
  ];
  const series = syntheticStormSeries({ now, points });
  const model = createWindModel(series);
  const current = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
  /** The peak of the big storm: 110 hours back, 30 hours long. */
  const peak = current + (-110 + 15) * HOUR_MS;

  it("blows harder up high, and much harder at a storm's peak", () => {
    const base = model.at("base", peak)!;
    const summit = model.at("summit", peak)!;
    expect(summit.gustKmh).toBeGreaterThan(50);
    expect(base.gustKmh).toBeLessThan(40);
    expect(summit.speedKmh).toBeGreaterThan(base.speedKmh * 1.6);
  });

  it("keeps the summit under 25 km/h sustained between storms", () => {
    const calm = current - 60 * HOUR_MS;
    expect(model.at("summit", calm)!.speedKmh).toBeLessThan(25);
    expect(orographicFactor(3753)).toBeGreaterThan(0.9);
  });
});
