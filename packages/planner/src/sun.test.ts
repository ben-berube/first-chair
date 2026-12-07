import { describe, expect, it } from "vitest";

import { sunFacing, sunPosition } from "./sun.ts";

// Copper Mountain.
const LAT = 39.48;
const LNG = -106.15;

describe("sunPosition", () => {
  it("puts the noon sun at 90° minus latitude plus declination, due south", () => {
    const summer = sunPosition(LAT, LNG, "2027-06-21T19:06:00Z");
    expect(summer.altitude).toBeCloseTo(90 - LAT + 23.44, 0);
    expect(summer.azimuth).toBeCloseTo(180, 0);

    const equinox = sunPosition(LAT, LNG, "2027-03-20T19:12:00Z");
    expect(equinox.altitude).toBeCloseTo(90 - LAT, 0);

    const winter = sunPosition(LAT, LNG, "2027-12-21T18:57:00Z");
    expect(winter.altitude).toBeCloseTo(90 - LAT - 23.44, 0);
    expect(Math.abs(winter.azimuth - 180)).toBeLessThan(2);
  });

  it("rises in the northeast around 5:40 a.m. MDT at the summer solstice", () => {
    expect(sunPosition(LAT, LNG, "2027-06-21T11:30:00Z").altitude).toBeLessThan(0);
    const up = sunPosition(LAT, LNG, "2027-06-21T11:45:00Z");
    expect(up.altitude).toBeGreaterThan(0);
    expect(up.altitude).toBeLessThan(2);
    expect(up.azimuth).toBeGreaterThan(50);
    expect(up.azimuth).toBeLessThan(65);
  });

  it("moves east to west through the day and is below the horizon at night", () => {
    const morning = sunPosition(LAT, LNG, "2027-06-21T15:00:00Z");
    const afternoon = sunPosition(LAT, LNG, "2027-06-21T23:00:00Z");
    expect(morning.azimuth).toBeGreaterThan(70);
    expect(morning.azimuth).toBeLessThan(110);
    expect(afternoon.azimuth).toBeGreaterThan(250);
    expect(afternoon.azimuth).toBeLessThan(300);
    expect(sunPosition(LAT, LNG, "2027-06-22T06:00:00Z").altitude).toBeLessThan(-10);
  });

  it("takes a Date, epoch milliseconds, or an ISO string", () => {
    const iso = "2027-01-15T18:00:00Z";
    const a = sunPosition(LAT, LNG, iso);
    expect(sunPosition(LAT, LNG, new Date(iso))).toEqual(a);
    expect(sunPosition(LAT, LNG, Date.parse(iso))).toEqual(a);
  });
});

describe("sunFacing", () => {
  const noon = { azimuth: 180, altitude: 30 };

  it("is positive toward the sun, negative away, and zero across it", () => {
    expect(sunFacing(noon, 180)).toBeCloseTo(Math.cos((30 * Math.PI) / 180));
    expect(sunFacing(noon, 0)).toBeCloseTo(-Math.cos((30 * Math.PI) / 180));
    expect(sunFacing(noon, 90)).toBeCloseTo(0);
  });

  it("matters less the higher the sun", () => {
    expect(sunFacing({ azimuth: 180, altitude: 70 }, 180)).toBeLessThan(sunFacing(noon, 180));
  });

  it("is zero with the sun down", () => {
    expect(sunFacing({ azimuth: 300, altitude: -5 }, 300)).toBe(0);
  });
});
