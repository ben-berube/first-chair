import { sunPosition } from "@/lib/map/sun";

/** The sun's altitude at civil dawn and dusk: bright enough to see the mountain without lights. */
export const CIVIL_TWILIGHT_DEGREES = -6;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export type DaylightWindow = { dawn: Date; dusk: Date };

export function isCivilDaylight(at: Date, lat: number, lng: number): boolean {
  return sunPosition(at, lat, lng).altitude > CIVIL_TWILIGHT_DEGREES;
}

/** Local solar noon on the solar day nearest `at`, ignoring the equation of time (under 17 minutes off). */
function solarNoon(at: Date, lng: number): number {
  const offset = (-lng / 15) * HOUR_MS;
  const day = Math.round((at.getTime() - offset - 12 * HOUR_MS) / (24 * HOUR_MS));
  return day * 24 * HOUR_MS + 12 * HOUR_MS + offset;
}

/** The instant in `[lo, hi]` where daylight starts (`rising`) or ends, to the minute. */
function crossing(lo: number, hi: number, lat: number, lng: number, rising: boolean): Date {
  while (hi - lo > MINUTE_MS / 2) {
    const mid = (lo + hi) / 2;
    if (isCivilDaylight(new Date(mid), lat, lng) === rising) hi = mid;
    else lo = mid;
  }
  return new Date(Math.round((lo + hi) / 2 / MINUTE_MS) * MINUTE_MS);
}

/**
 * Civil dawn and dusk around the solar noon nearest `at`, from the sun's position at `lat`/`lng`. Null on a day the
 * sun never reaches civil twilight, or never leaves it, which ski latitudes don't see.
 */
export function civilDaylight(at: Date, lat: number, lng: number): DaylightWindow | null {
  const noon = solarNoon(at, lng);
  const before = noon - 12 * HOUR_MS;
  const after = noon + 12 * HOUR_MS;
  if (!isCivilDaylight(new Date(noon), lat, lng)) return null;
  if (isCivilDaylight(new Date(before), lat, lng) || isCivilDaylight(new Date(after), lat, lng)) {
    return null;
  }
  return {
    dawn: crossing(before, noon, lat, lng, true),
    dusk: crossing(noon, after, lat, lng, false),
  };
}

/** Each day's civil daylight that overlaps `[from, to]`, clipped to it, oldest first. */
export function daylightWindows(from: Date, to: Date, lat: number, lng: number): DaylightWindow[] {
  const windows: DaylightWindow[] = [];
  for (let t = from.getTime() - 12 * HOUR_MS; t <= to.getTime() + 12 * HOUR_MS; t += 24 * HOUR_MS) {
    const w = civilDaylight(new Date(t), lat, lng);
    if (!w || w.dusk <= from || w.dawn >= to) continue;
    const dawn = new Date(Math.max(w.dawn.getTime(), from.getTime()));
    const dusk = new Date(Math.min(w.dusk.getTime(), to.getTime()));
    if (!windows.some((x) => x.dawn.getTime() === dawn.getTime())) windows.push({ dawn, dusk });
  }
  return windows.sort((a, b) => a.dawn.getTime() - b.dawn.getTime());
}

export type DaylightGap = { from: Date; to: Date; ms: number };

/**
 * The longest stretch of civil daylight in `[from, to]` with no frame, counting from dawn to the first frame and from
 * the last frame to dusk. Night doesn't count. Null when there is no daylight in the span.
 */
export function longestDaylightGap(
  frameTimes: readonly number[],
  from: Date,
  to: Date,
  lat: number,
  lng: number,
): DaylightGap | null {
  let longest: DaylightGap | null = null;
  for (const { dawn, dusk } of daylightWindows(from, to, lat, lng)) {
    const inside = frameTimes.filter((t) => t >= dawn.getTime() && t <= dusk.getTime());
    const edges = [dawn.getTime(), ...inside, dusk.getTime()];
    for (let i = 1; i < edges.length; i++) {
      const ms = edges[i]! - edges[i - 1]!;
      if (!longest || ms > longest.ms) {
        longest = { from: new Date(edges[i - 1]!), to: new Date(edges[i]!), ms };
      }
    }
  }
  return longest;
}
