import type { Position } from "./types.ts";

const RAD = Math.PI / 180;
const M_PER_DEG_LAT = 110_574;
const M_PER_DEG_LNG_EQUATOR = 111_320;

/** A point in meters east and north of a resort's origin, with its elevation when mapped. */
export type XY = { x: number; y: number; z: number | null };

/** Equirectangular projection around one origin: under a meter off across a ski area, and cheap. */
export type Projection = (p: Position) => XY;

export function projection(originLng: number, originLat: number): Projection {
  const kx = M_PER_DEG_LNG_EQUATOR * Math.cos(originLat * RAD);
  return (p) => {
    const z = p[2];
    return {
      x: ((p[0] ?? 0) - originLng) * kx,
      y: ((p[1] ?? 0) - originLat) * M_PER_DEG_LAT,
      z: z !== undefined && Number.isFinite(z) ? z : null,
    };
  };
}

export const distance = (a: XY, b: XY) => Math.hypot(b.x - a.x, b.y - a.y);

/** Compass bearing from `a` to `b`, degrees clockwise from north. */
export function bearing(a: XY, b: XY): number {
  return mod360(Math.atan2(b.x - a.x, b.y - a.y) / RAD);
}

export const mod360 = (d: number) => ((d % 360) + 360) % 360;

/** The smallest angle between two bearings, 0 to 180. */
export function angleBetween(a: number, b: number): number {
  const d = Math.abs(mod360(a) - mod360(b));
  return d > 180 ? 360 - d : d;
}

export type Box = { minX: number; minY: number; maxX: number; maxY: number };

export function boxOf(points: readonly XY[]): Box {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

export const nearBox = (b: Box, p: XY, r: number) =>
  p.x >= b.minX - r && p.x <= b.maxX + r && p.y >= b.minY - r && p.y <= b.maxY + r;

/** The closest point of a polyline to `p`: its distance, and the elevation there where the line has elevations. */
export function closestOnLine(p: XY, line: readonly XY[]): { distanceM: number; z: number | null } {
  let best = Infinity;
  let bestZ: number | null = null;
  if (line.length === 1) return { distanceM: distance(p, line[0]!), z: line[0]!.z };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t =
      len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    const d = Math.hypot(a.x + t * dx - p.x, a.y + t * dy - p.y);
    if (d < best) {
      best = d;
      bestZ = a.z !== null && b.z !== null ? a.z + t * (b.z - a.z) : (a.z ?? b.z);
    }
  }
  return { distanceM: best, z: bestZ };
}

export function lineLength(line: readonly XY[]): number {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += distance(line[i - 1]!, line[i]!);
  return total;
}

/**
 * Points every `step` meters along a polyline, starting at its first point: where OpenSkiData's elevation profile
 * heights were sampled.
 */
export function resample(line: readonly XY[], step: number, count: number): XY[] {
  const out: XY[] = [];
  if (line.length === 0 || step <= 0) return out;
  let seg = 1;
  let segStart = 0;
  for (let i = 0; i < count; i++) {
    const target = i * step;
    while (seg < line.length) {
      const len = distance(line[seg - 1]!, line[seg]!);
      if (segStart + len >= target) break;
      segStart += len;
      seg++;
    }
    if (seg >= line.length) {
      const last = line[line.length - 1]!;
      out.push({ x: last.x, y: last.y, z: null });
      continue;
    }
    const a = line[seg - 1]!;
    const b = line[seg]!;
    const len = distance(a, b);
    const f = len > 0 ? (target - segStart) / len : 0;
    out.push({ x: a.x + f * (b.x - a.x), y: a.y + f * (b.y - a.y), z: null });
  }
  return out;
}
