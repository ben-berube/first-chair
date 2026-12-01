import type { CameraPose } from "@firstchair/resorts";

export type { CameraPose };

/** MapLibre bearings run -180..180; the registry stores 0..360. */
export function normalizeBearing(bearing: number): number {
  const b = ((bearing % 360) + 360) % 360;
  return b >= 359.95 ? 0 : b;
}

const round = (v: number, places: number) => {
  const f = 10 ** places;
  return Math.round(v * f) / f;
};

/** A pose with registry conventions and stable precision, from a live camera. */
export function toPose(camera: {
  center: { lng: number; lat: number };
  zoom: number;
  pitch: number;
  bearing: number;
}): CameraPose {
  return {
    center: [round(camera.center.lng, 5), round(camera.center.lat, 5)],
    zoom: round(camera.zoom, 2),
    pitch: round(camera.pitch, 1),
    bearing: round(normalizeBearing(camera.bearing), 1),
  };
}

export function poseKey(pose: CameraPose): string {
  return [...pose.center, pose.zoom, pose.pitch, pose.bearing].join(",");
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;

/** "NW 312°" */
export function headingLabel(bearing: number): string {
  const b = Math.round(normalizeBearing(bearing)) % 360;
  return `${COMPASS[Math.round(b / 45) % 8]} ${String(b).padStart(3, "0")}°`;
}

/** Long hops between resorts jump instead of crossing a continent at street level. */
export const FLY_MAX_DURATION_MS = 9000;
