import { describe, expect, it } from "vitest";

import { sunPosition } from "./sun";

const COPPER = { lat: 39.478, lng: -106.158 };

describe("sunPosition", () => {
  it("puts the equinox noon sun due south at 90° minus latitude", () => {
    // Solar noon at Copper on the March 2026 equinox is about 19:10 UTC.
    const sun = sunPosition(new Date("2026-03-20T19:10:00Z"), COPPER.lat, COPPER.lng);
    expect(sun.azimuth).toBeGreaterThan(177);
    expect(sun.azimuth).toBeLessThan(183);
    expect(sun.altitude).toBeCloseTo(90 - COPPER.lat, 0);
  });

  it("rises in the east-southeast on a winter morning", () => {
    // The geometric center of the sun crosses the horizon at Copper about 07:26 MST on 2026-12-21.
    const sun = sunPosition(new Date("2026-12-21T14:26:00Z"), COPPER.lat, COPPER.lng);
    expect(Math.abs(sun.altitude)).toBeLessThan(0.5);
    expect(sun.azimuth).toBeGreaterThan(115);
    expect(sun.azimuth).toBeLessThan(125);
  });

  it("is low in the winter sky at noon and below the horizon at midnight", () => {
    const noon = sunPosition(new Date("2026-12-21T19:05:00Z"), COPPER.lat, COPPER.lng);
    expect(noon.altitude).toBeCloseTo(90 - COPPER.lat - 23.44, 0);
    const midnight = sunPosition(new Date("2026-12-22T07:05:00Z"), COPPER.lat, COPPER.lng);
    expect(midnight.altitude).toBeLessThan(-60);
  });

  it("sets in the west-northwest on a summer evening", () => {
    // Sunset at Copper on 2026-06-21 is about 20:30 MDT (02:30 UTC next day).
    const sun = sunPosition(new Date("2026-06-22T02:30:00Z"), COPPER.lat, COPPER.lng);
    expect(Math.abs(sun.altitude)).toBeLessThan(1.5);
    expect(sun.azimuth).toBeGreaterThan(295);
    expect(sun.azimuth).toBeLessThan(305);
  });

  it("handles the southern hemisphere (Thredbo noon sun is due north)", () => {
    const sun = sunPosition(new Date("2026-12-21T02:00:00Z"), -36.5, 148.3);
    expect(sun.azimuth < 10 || sun.azimuth > 350).toBe(true);
    expect(sun.altitude).toBeGreaterThan(70);
  });
});
