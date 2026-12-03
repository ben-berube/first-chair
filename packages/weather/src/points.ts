import type { Resort } from "@firstchair/resorts/schema";

export const POINT_NAMES = ["base", "mid", "summit"] as const;
export type PointName = (typeof POINT_NAMES)[number];

export type WeatherPointSpec = {
  point: PointName;
  lng: number;
  lat: number;
  elevationM: number;
  /** True when the registry has no point and this one was derived from base and summit. */
  derived: boolean;
};

/**
 * Base, mid, and summit for a resort. The registry's `weatherPoints.mid` is optional; without it the
 * mid point sits halfway between base and summit in position and elevation, which is close enough
 * for an elevation-corrected model value.
 */
export function weatherPointsFor(resort: Pick<Resort, "weatherPoints">): WeatherPointSpec[] {
  const { base, mid, summit } = resort.weatherPoints;
  const spec = (point: PointName, [lng, lat, elevationM]: readonly number[], derived = false) => ({
    point,
    lng: lng!,
    lat: lat!,
    elevationM: elevationM!,
    derived,
  });
  const midpoint = mid ?? [
    round((base[0] + summit[0]) / 2, 5),
    round((base[1] + summit[1]) / 2, 5),
    Math.round((base[2] + summit[2]) / 2),
  ];
  return [spec("base", base), spec("mid", midpoint, !mid), spec("summit", summit)];
}

function round(value: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}
