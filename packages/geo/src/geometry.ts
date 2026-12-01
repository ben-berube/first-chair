import type { BBox, Geometry, PolygonalGeometry, Position } from "./geojson.ts";

const EARTH_DIAMETER_KM = 12742;
const RAD = Math.PI / 180;
const KM_PER_DEG_LAT = 111.32;

export function haversineKm(a: Position, b: Position): number {
  const [lng1 = 0, lat1 = 0] = a;
  const [lng2 = 0, lat2 = 0] = b;
  const dLat = (lat2 - lat1) * RAD;
  const dLng = (lng2 - lng1) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLng / 2) ** 2;
  return EARTH_DIAMETER_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function* positions(g: Geometry): Generator<Position> {
  switch (g.type) {
    case "Point":
      yield g.coordinates;
      return;
    case "MultiPoint":
    case "LineString":
      yield* g.coordinates;
      return;
    case "MultiLineString":
    case "Polygon":
      for (const line of g.coordinates) yield* line;
      return;
    case "MultiPolygon":
      for (const poly of g.coordinates) for (const ring of poly) yield* ring;
      return;
    default: {
      const unknown: never = g;
      throw new Error(`unsupported geometry ${JSON.stringify(unknown)}`);
    }
  }
}

export function extendBBox(box: BBox | undefined, g: Geometry): BBox | undefined {
  let out = box ? ([...box] as BBox) : undefined;
  for (const [x, y] of positions(g)) {
    if (x === undefined || y === undefined) continue;
    if (!out) out = [x, y, x, y];
    else {
      if (x < out[0]) out[0] = x;
      if (y < out[1]) out[1] = y;
      if (x > out[2]) out[2] = x;
      if (y > out[3]) out[3] = y;
    }
  }
  return out;
}

export function bboxOf(geometries: Iterable<Geometry>): BBox | undefined {
  let box: BBox | undefined;
  for (const g of geometries) box = extendBBox(box, g);
  return box;
}

/** Grows a bbox by `km` on every side. */
export function bufferBBox([w, s, e, n]: BBox, km: number): BBox {
  const dLat = km / KM_PER_DEG_LAT;
  const midLat = ((s + n) / 2) * RAD;
  const dLng = km / (KM_PER_DEG_LAT * Math.max(Math.cos(midLat), 0.01));
  return [w - dLng, s - dLat, e + dLng, n + dLat];
}

export function bboxContains([w, s, e, n]: BBox, [x = NaN, y = NaN]: Position): boolean {
  return x >= w && x <= e && y >= s && y <= n;
}

function inRing(x: number, y: number, ring: Position[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi = 0, yi = 0] = ring[i]!;
    const [xj = 0, yj = 0] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function inPolygon(x: number, y: number, rings: Position[][]): boolean {
  const [outer, ...holes] = rings;
  if (!outer || !inRing(x, y, outer)) return false;
  return !holes.some((hole) => inRing(x, y, hole));
}

export function pointInPolygonal([x = NaN, y = NaN]: Position, g: PolygonalGeometry): boolean {
  if (g.type === "Polygon") return inPolygon(x, y, g.coordinates);
  return g.coordinates.some((poly) => inPolygon(x, y, poly));
}

/** Distance from p to segment ab, in km, using an equirectangular projection centred on p. */
function segmentKm(p: Position, a: Position, b: Position): number {
  const [px = 0, py = 0] = p;
  const kx = KM_PER_DEG_LAT * Math.cos(py * RAD);
  const ax = ((a[0] ?? 0) - px) * kx;
  const ay = ((a[1] ?? 0) - py) * KM_PER_DEG_LAT;
  const bx = ((b[0] ?? 0) - px) * kx;
  const by = ((b[1] ?? 0) - py) * KM_PER_DEG_LAT;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

function linesKm(p: Position, lines: Position[][]): number {
  let best = Infinity;
  for (const line of lines) {
    if (line.length === 1) best = Math.min(best, haversineKm(p, line[0]!));
    for (let i = 1; i < line.length; i++)
      best = Math.min(best, segmentKm(p, line[i - 1]!, line[i]!));
  }
  return best;
}

/** Distance in km from a point to a geometry; 0 when the point is inside a polygon. */
export function distanceKm(p: Position, g: Geometry): number {
  switch (g.type) {
    case "Point":
      return haversineKm(p, g.coordinates);
    case "MultiPoint":
      return Math.min(...g.coordinates.map((c) => haversineKm(p, c)));
    case "LineString":
      return linesKm(p, [g.coordinates]);
    case "MultiLineString":
      return linesKm(p, g.coordinates);
    case "Polygon":
      return pointInPolygonal(p, g) ? 0 : linesKm(p, g.coordinates);
    case "MultiPolygon":
      return pointInPolygonal(p, g) ? 0 : linesKm(p, g.coordinates.flat());
    default: {
      const unknown: never = g;
      throw new Error(`unsupported geometry ${JSON.stringify(unknown)}`);
    }
  }
}

export function isPolygonal(g: Geometry): g is PolygonalGeometry {
  return g.type === "Polygon" || g.type === "MultiPolygon";
}
