/** Degrees. Azimuth is clockwise from true north; altitude is above the horizon (negative at night). */
export type SunPosition = { azimuth: number; altitude: number };

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const J2000 = 2451545;
const UNIX_EPOCH_JD = 2440587.5;

const mod360 = (d: number) => ((d % 360) + 360) % 360;

/**
 * Low-precision solar position (Astronomical Almanac approximation, about 0.5° accuracy).
 * Good enough to light the scene; the day planner gets a precise version in packages/planner.
 */
export function sunPosition(date: Date, lat: number, lng: number): SunPosition {
  const n = date.getTime() / 86_400_000 + UNIX_EPOCH_JD - J2000;
  const meanLongitude = mod360(280.46 + 0.9856474 * n);
  const meanAnomaly = mod360(357.528 + 0.9856003 * n) * RAD;
  const eclipticLongitude =
    (meanLongitude + 1.915 * Math.sin(meanAnomaly) + 0.02 * Math.sin(2 * meanAnomaly)) * RAD;
  const obliquity = (23.439 - 0.0000004 * n) * RAD;

  const rightAscension = Math.atan2(
    Math.cos(obliquity) * Math.sin(eclipticLongitude),
    Math.cos(eclipticLongitude),
  );
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(eclipticLongitude));

  const siderealTime = mod360(280.46061837 + 360.98564736629 * n + lng);
  const hourAngle = siderealTime * RAD - rightAscension;
  const phi = lat * RAD;

  const altitude = Math.asin(
    Math.sin(phi) * Math.sin(declination) +
      Math.cos(phi) * Math.cos(declination) * Math.cos(hourAngle),
  );
  const azimuth = Math.atan2(
    Math.sin(hourAngle),
    Math.cos(hourAngle) * Math.sin(phi) - Math.tan(declination) * Math.cos(phi),
  );

  return { azimuth: mod360(azimuth * DEG + 180), altitude: altitude * DEG };
}
