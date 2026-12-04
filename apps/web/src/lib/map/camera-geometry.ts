import type { Camera } from "@firstchair/adapters";

import type { CameraPose } from "./pose";

const EARTH_RADIUS_M = 6_371_008.8;
const EARTH_CIRCUMFERENCE_M = 2 * Math.PI * EARTH_RADIUS_M;
/** MapLibre's world is 512 pixels wide at zoom 0. */
const TILE_SIZE = 512;
const RAD = Math.PI / 180;

/** Horizontal field of view assumed for a camera the registry gives a bearing but no fov. */
export const DEFAULT_CAMERA_FOV = 60;
export const DEFAULT_FRAME_ASPECT = 16 / 9;
/** Meters above the ground a webcam is assumed to hang: a mast, a lift terminal roof, a lodge eave. */
export const CAMERA_MOUNT_M = 10;
/** How far the bearing wedge reaches over the ground in front of a camera. */
export const WEDGE_LENGTH_M = 450;
/** Below this zoom, billboards that would overlap collapse into the first of them with a count. */
export const CLUSTER_MAX_ZOOM = 15;
/** The map's pitch limit, from MountainMap. */
export const MAX_MAP_PITCH = 85;

export type LngLat = [number, number];

/** The point `distanceM` along `bearingDeg` from `lng, lat`. Flat-earth, which is well inside a meter over a resort. */
export function destination(
  lng: number,
  lat: number,
  bearingDeg: number,
  distanceM: number,
): LngLat {
  const b = bearingDeg * RAD;
  const dLat = (distanceM * Math.cos(b)) / EARTH_RADIUS_M;
  const midLat = lat * RAD + dLat / 2;
  const dLng = (distanceM * Math.sin(b)) / (EARTH_RADIUS_M * Math.cos(midLat));
  return [lng + dLng / RAD, lat + dLat / RAD];
}

/** A frame's vertical field of view from its horizontal one and its width over height. */
export function verticalFov(horizontalFovDeg: number, aspect: number): number {
  return (2 * Math.atan(Math.tan((horizontalFovDeg * RAD) / 2) / aspect)) / RAD;
}

/**
 * The map pitch for looking through a camera. Webcams are aimed a little below level so the horizon sits about a third
 * of the way down the frame; that is `vfov / 6` above the frame's center, so the map tilts its view down by as much.
 * MapLibre measures pitch from straight down, so level is 90.
 */
export function lookThroughPitch(horizontalFovDeg: number, aspect: number): number {
  const tilt = verticalFov(horizontalFovDeg, aspect) / 6;
  return Math.min(MAX_MAP_PITCH, Math.max(60, 90 - tilt));
}

export type LookThroughInput = {
  lng: number;
  lat: number;
  /** The camera's altitude in meters above sea level, on the terrain as drawn. */
  altitudeM: number;
  bearing: number;
  pitch: number;
  /** Ground elevation as drawn, or null where none is loaded. */
  groundAt: (lng: number, lat: number) => number | null;
  viewportHeightPx: number;
  verticalFovDeg: number;
};

/** A MapLibre camera: the center it looks at, at `elevation`, from `zoom` away along `pitch` and `bearing`. */
export type LookThroughCamera = {
  center: LngLat;
  zoom: number;
  pitch: number;
  bearing: number;
  /** The center's elevation in meters, which is the ray's height where it meets the ground. */
  elevation: number;
};

const RAY_STEP_M = 40;
const RAY_MAX_M = 30_000;
/** Where the center goes when the view ray clears every loaded tile, e.g. a camera aimed at the horizon. */
const FALLBACK_CENTER_M = 2_000;

/** Meters between the camera and the center for a zoom, by MapLibre's relation between the two. */
export function centerDistanceM(
  zoom: number,
  lat: number,
  viewportHeightPx: number,
  vfovDeg: number,
) {
  const focalPx = viewportHeightPx / 2 / Math.tan((vfovDeg * RAD) / 2);
  return (focalPx * EARTH_CIRCUMFERENCE_M * Math.cos(lat * RAD)) / (TILE_SIZE * 2 ** zoom);
}

function zoomForDistance(
  distanceM: number,
  lat: number,
  viewportHeightPx: number,
  vfovDeg: number,
) {
  return Math.log2(centerDistanceM(0, lat, viewportHeightPx, vfovDeg) / distanceM);
}

/**
 * The MapLibre camera standing at a webcam. MapLibre places a camera by the point it looks at, so the view ray is walked
 * out from the webcam to where it meets the ground, and that becomes the center. Clamped to the ground there, the
 * center then puts the camera back at the webcam.
 */
export function lookThroughCamera({
  lng,
  lat,
  altitudeM,
  bearing,
  pitch,
  groundAt,
  viewportHeightPx,
  verticalFovDeg,
}: LookThroughInput): LookThroughCamera {
  const dropPerM = Math.tan((90 - pitch) * RAD);
  const rayZ = (out: number) => altitudeM - out * dropPerM;
  const below = (out: number) => {
    const [x, y] = destination(lng, lat, bearing, out);
    const ground = groundAt(x, y);
    return ground !== null && ground >= rayZ(out);
  };
  let out = FALLBACK_CENTER_M;
  for (let h = RAY_STEP_M, prev = 0; h <= RAY_MAX_M; prev = h, h += RAY_STEP_M) {
    if (!below(h)) continue;
    let [lo, hi] = [prev, h];
    for (let i = 0; i < 8; i++) {
      const mid = (lo + hi) / 2;
      if (below(mid)) hi = mid;
      else lo = mid;
    }
    out = hi;
    break;
  }
  const center = destination(lng, lat, bearing, out);
  const distance = out / Math.sin(pitch * RAD);
  return {
    center,
    zoom: zoomForDistance(distance, center[1], viewportHeightPx, verticalFovDeg),
    pitch,
    bearing,
    elevation: rayZ(out),
  };
}

/** Where the camera of a MapLibre pose stands: the inverse of `lookThroughCamera`, for checking it. */
export function cameraPosition(
  view: LookThroughCamera,
  viewportHeightPx: number,
  vfovDeg: number,
): { lng: number; lat: number; altitudeM: number } {
  const d = centerDistanceM(view.zoom, view.center[1], viewportHeightPx, vfovDeg);
  const [lng, lat] = destination(
    view.center[0],
    view.center[1],
    view.bearing + 180,
    d * Math.sin(view.pitch * RAD),
  );
  return { lng, lat, altitudeM: view.elevation + d * Math.cos(view.pitch * RAD) };
}

export type Rect = { left: number; top: number; width: number; height: number };
export type Insets = { top: number; right: number; bottom: number; left: number };

/**
 * Where a camera's frame lines up with the map seen through it: centered on the map's vanishing point (the middle of
 * the padded view), and scaled so the frame's vertical field of view spans the same angle as the map's.
 */
export function comparisonFrame({
  viewport,
  padding,
  mapVerticalFovDeg,
  cameraFovDeg,
  aspect,
}: {
  viewport: { width: number; height: number };
  padding: Insets;
  mapVerticalFovDeg: number;
  cameraFovDeg: number;
  aspect: number;
}): Rect {
  const camV = verticalFov(cameraFovDeg, aspect);
  const height =
    (viewport.height * Math.tan((camV * RAD) / 2)) / Math.tan((mapVerticalFovDeg * RAD) / 2);
  const width = height * aspect;
  const cx = padding.left + (viewport.width - padding.left - padding.right) / 2;
  const cy = padding.top + (viewport.height - padding.top - padding.bottom) / 2;
  return { left: cx - width / 2, top: cy - height / 2, width, height };
}

const SIZE_STOPS = { from: { zoom: 12.5, px: 38 }, to: { zoom: 16.5, px: 84 } } as const;

/** A billboard's card height in pixels: legible over the whole resort, and no bigger than a thumbnail up close. */
export function billboardHeightPx(zoom: number): number {
  const { from, to } = SIZE_STOPS;
  const t = Math.min(1, Math.max(0, (zoom - from.zoom) / (to.zoom - from.zoom)));
  return Math.round(from.px + (to.px - from.px) * t);
}

export type ScreenPoint = { id: string; x: number; y: number };
export type Cluster<T extends ScreenPoint> = { lead: T; members: T[] };

/**
 * Groups billboards whose cards would overlap on screen. Points are taken in order, so earlier ones (the registry's
 * headline cams) lead; `pinnedId` always leads, so an open camera keeps its own billboard. At or above
 * CLUSTER_MAX_ZOOM every camera stands alone.
 */
export function clusterPoints<T extends ScreenPoint>(
  points: readonly T[],
  box: { width: number; height: number },
  zoom: number,
  pinnedId: string | null = null,
): Cluster<T>[] {
  if (zoom >= CLUSTER_MAX_ZOOM) return points.map((p) => ({ lead: p, members: [] }));
  const ordered = pinnedId
    ? [...points.filter((p) => p.id === pinnedId), ...points.filter((p) => p.id !== pinnedId)]
    : points;
  const clusters: Cluster<T>[] = [];
  for (const p of ordered) {
    const host = clusters.find(
      ({ lead }) => Math.abs(lead.x - p.x) < box.width && Math.abs(lead.y - p.y) < box.height,
    );
    if (host) host.members.push(p);
    else clusters.push({ lead: p, members: [] });
  }
  return clusters;
}

/**
 * Where a panel anchored to a billboard goes: beside it on the right if it fits, else on the left, vertically centered
 * on it, and kept inside `bounds` either way.
 */
export function anchorPanel({
  anchor,
  size,
  bounds,
  gap = 12,
}: {
  anchor: { left: number; top: number; right: number; bottom: number };
  size: { width: number; height: number };
  bounds: { left: number; top: number; right: number; bottom: number };
  gap?: number;
}): { left: number; top: number; side: "right" | "left" } {
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)));
  const right = anchor.right + gap;
  const left = anchor.left - gap - size.width;
  const side = right + size.width <= bounds.right || left < bounds.left ? "right" : "left";
  const x = clamp(side === "right" ? right : left, bounds.left, bounds.right - size.width);
  const y = clamp(
    (anchor.top + anchor.bottom) / 2 - size.height / 2,
    bounds.top,
    bounds.bottom - size.height,
  );
  return { left: x, top: y, side };
}

/** Close enough to read a camera's billboard and its wedge, looking the way the camera does. */
const FOCUS = { zoom: 15.6, pitch: 60 } as const;

/** The pose for flying to a camera's billboard from the Cameras panel. */
export function cameraFocusPose(camera: Camera, current: CameraPose | null): CameraPose {
  const [lng, lat] = camera.position;
  return {
    center: [lng, lat],
    zoom: Math.max(current?.zoom ?? 0, FOCUS.zoom),
    pitch: FOCUS.pitch,
    bearing: camera.bearing ?? current?.bearing ?? 0,
  };
}

/** The camera's horizontal field of view, or the default for one the registry leaves out. */
export const cameraFov = (camera: Camera) => camera.fov ?? DEFAULT_CAMERA_FOV;

/** Only a camera with a bearing frames a view the map can look through; snow stake close-ups have none. */
export const canLookThrough = (camera: Camera) => camera.bearing !== undefined;
