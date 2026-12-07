/** Degrees. Azimuth is clockwise from true north; altitude is above the horizon, negative at night. */
export type SunPosition = { azimuth: number; altitude: number };

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const UNIX_EPOCH_JD = 2440587.5;
const J2000 = 2451545;
const DAY_MS = 86_400_000;

const mod = (x: number, m: number) => ((x % m) + m) % m;

/** Atmospheric refraction near the horizon, degrees, from the NOAA solar calculator. */
function refraction(altitude: number): number {
  if (altitude > 85) return 0;
  const t = Math.tan(altitude * RAD);
  let arcsec: number;
  if (altitude > 5) arcsec = 58.1 / t - 0.07 / t ** 3 + 0.000086 / t ** 5;
  else if (altitude > -0.575)
    arcsec =
      1735 + altitude * (-518.2 + altitude * (103.4 + altitude * (-12.79 + altitude * 0.711)));
  else arcsec = -20.772 / t;
  return arcsec / 3600;
}

/**
 * The sun's position seen from `lat`/`lng` at `t`, by the NOAA solar calculator (Meeus): within about 0.01° for
 * dates near the present, with refraction, so the altitude is where the sun appears.
 */
export function sunPosition(lat: number, lng: number, t: Date | number | string): SunPosition {
  const ms = typeof t === "number" ? t : typeof t === "string" ? Date.parse(t) : t.getTime();
  const jc = (ms / DAY_MS + UNIX_EPOCH_JD - J2000) / 36525;

  const meanLong = mod(280.46646 + jc * (36000.76983 + jc * 0.0003032), 360);
  const meanAnom = 357.52911 + jc * (35999.05029 - 0.0001537 * jc);
  const ecc = 0.016708634 - jc * (0.000042037 + 0.0000001267 * jc);
  const m = meanAnom * RAD;
  const center =
    Math.sin(m) * (1.914602 - jc * (0.004817 + 0.000014 * jc)) +
    Math.sin(2 * m) * (0.019993 - 0.000101 * jc) +
    Math.sin(3 * m) * 0.000289;
  const omega = (125.04 - 1934.136 * jc) * RAD;
  const appLong = (meanLong + center - 0.00569 - 0.00478 * Math.sin(omega)) * RAD;
  const meanObliq = 23 + (26 + (21.448 - jc * (46.815 + jc * (0.00059 - jc * 0.001813))) / 60) / 60;
  const obliq = (meanObliq + 0.00256 * Math.cos(omega)) * RAD;
  const decl = Math.asin(Math.sin(obliq) * Math.sin(appLong));

  const y = Math.tan(obliq / 2) ** 2;
  const l0 = meanLong * RAD;
  const eqTimeMin =
    4 *
    DEG *
    (y * Math.sin(2 * l0) -
      2 * ecc * Math.sin(m) +
      4 * ecc * y * Math.sin(m) * Math.cos(2 * l0) -
      0.5 * y * y * Math.sin(4 * l0) -
      1.25 * ecc * ecc * Math.sin(2 * m));

  const utcMinutes = mod(ms, DAY_MS) / 60_000;
  const trueSolarMin = mod(utcMinutes + eqTimeMin + 4 * lng, 1440);
  const hourAngle = (trueSolarMin / 4 - 180) * RAD;
  const phi = lat * RAD;

  const altitude =
    Math.asin(
      Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(hourAngle),
    ) * DEG;
  const azimuth =
    Math.atan2(
      Math.sin(hourAngle),
      Math.cos(hourAngle) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi),
    ) *
      DEG +
    180;

  return { azimuth: mod(azimuth, 360), altitude: altitude + refraction(altitude) };
}

/**
 * How much a slope faces the sun, from -1 (straight away from a sun on the horizon) to 1 (straight at it): the part
 * of the sun's direction along the slope's aspect, which is what an aspect adds over flat ground whatever the pitch.
 * Zero with the sun down. `aspectDeg` is the direction the slope faces, clockwise from north.
 */
export function sunFacing(sun: SunPosition, aspectDeg: number): number {
  if (sun.altitude <= 0) return 0;
  return Math.cos(sun.altitude * RAD) * Math.cos((sun.azimuth - aspectDeg) * RAD);
}
