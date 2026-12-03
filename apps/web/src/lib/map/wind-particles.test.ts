import type { WindStop } from "@firstchair/weather/wind";
import { describe, expect, it } from "vitest";

import {
  boxLngLat,
  FLOW_TIME_SCALE,
  heightGrid,
  particleCount,
  sampleHeights,
  shaderWind,
  windBox,
} from "./wind-particles";

const COPPER: [number, number] = [-106.152, 39.5];

const stop = (
  point: WindStop["point"],
  elevationM: number,
  speedKmh: number,
  fromDeg: number,
  gustKmh = speedKmh * 1.5,
): WindStop => ({ point, elevationM, speedKmh, gustKmh, fromDeg });

describe("windBox", () => {
  it("is a 6 km square around the center with nothing to cover", () => {
    const box = windBox(COPPER, []);
    expect(box.widthM).toBe(6000);
    expect(box.heightM).toBe(6000);
    const [lng, lat] = boxLngLat(box, 3000, 3000);
    expect(lng).toBeCloseTo(COPPER[0], 4);
    expect(lat).toBeCloseTo(COPPER[1], 4);
  });

  it("pads what it covers and caps the size", () => {
    const box = windBox(COPPER, [
      [-106.2, 39.47],
      [-106.1, 39.53],
    ]);
    expect(box.widthM).toBeGreaterThan(8500 + 2900);
    expect(box.heightM).toBeGreaterThan(6600 + 2900);
    const huge = windBox(COPPER, [
      [-107, 39],
      [-105, 40],
    ]);
    expect(huge.widthM).toBe(16000);
    expect(huge.heightM).toBe(16000);
  });

  it("skips positions without coordinates", () => {
    expect(windBox(COPPER, [[Number.NaN, 39.9]])).toEqual(windBox(COPPER, []));
  });
});

describe("particles and heights", () => {
  it("scales particles with area, within bounds", () => {
    expect(particleCount({ origin: [0, 0], widthM: 6000, heightM: 6000 })).toBe(2520);
    expect(particleCount({ origin: [0, 0], widthM: 1000, heightM: 1000 })).toBe(1500);
    expect(particleCount({ origin: [0, 0], widthM: 16000, heightM: 16000 })).toBe(6000);
  });

  it("samples the terrain row by row from the south, storing unknowns as 0", () => {
    const box = windBox(COPPER, []);
    const { cols, rows } = heightGrid(box);
    expect([cols, rows]).toEqual([76, 76]);
    const heights = sampleHeights(box, (_lng, lat) => (lat > COPPER[1] ? null : lat * 100));
    expect(heights.data).toHaveLength(cols * rows);
    expect(heights.data[0]).toBeCloseTo(box.origin[1] * 100, 1);
    expect(heights.data[cols * rows - 1]).toBe(0);
  });
});

describe("shaderWind", () => {
  it("blows toward where the wind goes, faster with speed", () => {
    const w = shaderWind([
      stop("base", 2900, 18, 270),
      stop("mid", 3400, 36, 270),
      stop("summit", 3800, 72, 0),
    ]);
    expect(w.elevations).toEqual([2900, 3400, 3800]);
    expect(w.east[0]).toBeCloseTo((18 / 3.6) * FLOW_TIME_SCALE);
    expect(w.east[1]).toBeCloseTo(2 * w.east[0]);
    expect(w.north[2]).toBeCloseTo(-(72 / 3.6) * FLOW_TIME_SCALE);
    expect(w.gusts).toEqual([27, 54, 108]);
  });

  it("repeats the nearest stop when the series has fewer than three, and is still air with none", () => {
    const one = shaderWind([stop("summit", 3800, 36, 90)]);
    expect(one.elevations).toEqual([3800, 3800, 3800]);
    expect(one.east.every((v) => v < 0)).toBe(true);
    expect(shaderWind([]).gusts).toEqual([0, 0, 0]);
  });
});
