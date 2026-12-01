import { wrapLng } from "./fly-in";
import type { CameraPose } from "./pose";

export type TileSource = { tiles: readonly string[]; tileSize: number; maxzoom: number };
export type TileId = { z: number; x: number; y: number };

const MAX_LAT = 85.051129;

/** Fractional slippy-map tile coordinates of a point at zoom `z`. */
export function tileXY(lng: number, lat: number, z: number): [number, number] {
  const n = 2 ** z;
  const phi = (Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180;
  const x = ((wrapLng(lng) + 180) / 360) * n;
  const y = ((1 - Math.log(Math.tan(phi) + 1 / Math.cos(phi)) / Math.PI) / 2) * n;
  return [x, Math.min(n - 1e-9, Math.max(0, y))];
}

/** The tile zoom MapLibre draws a source at for a camera zoom: 512 px world tiles, rounded as raster sources are. */
export function sourceTileZoom(zoom: number, source: Pick<TileSource, "tileSize" | "maxzoom">) {
  return Math.max(0, Math.min(source.maxzoom, Math.round(zoom + Math.log2(512 / source.tileSize))));
}

/** A square of tiles `radius` deep around a point, nearest first. x wraps round the world; y stops at the poles. */
export function tilesAround(lng: number, lat: number, z: number, radius: number): TileId[] {
  const n = 2 ** z;
  const [fx, fy] = tileXY(lng, lat, z);
  const cx = Math.floor(fx);
  const cy = Math.floor(fy);
  const out: (TileId & { d: number })[] = [];
  for (let dy = -radius; dy <= radius; dy++) {
    const y = cy + dy;
    if (y < 0 || y >= n) continue;
    for (let dx = -radius; dx <= radius; dx++) {
      const x = (((cx + dx) % n) + n) % n;
      out.push({ z, x, y, d: Math.hypot(cx + dx + 0.5 - fx, y + 0.5 - fy) });
    }
  }
  const seen = new Set<string>();
  return out
    .sort((a, b) => a.d - b.d)
    .filter(({ x, y }) => {
      const k = `${x}/${y}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map(({ z: tz, x, y }) => ({ z: tz, x, y }));
}

/** The 2×2 block of tiles nearest a point. */
function blockAround(lng: number, lat: number, z: number): TileId[] {
  return tilesAround(lng, lat, z, 1).slice(0, 4);
}

/**
 * Tiles a dive onto `pose` needs, most important first, since a slow connection may only get through the start of the
 * list: a few coarse parents so the target is never drawn empty, then what the camera sees on arrival, then the block
 * under the target at every other zoom on the way down, then wider squares the pitched camera sees toward the horizon.
 */
export function flyInTiles(pose: CameraPose, source: TileSource, fromZoom: number): TileId[] {
  const [lng, lat] = pose.center;
  const top = sourceTileZoom(pose.zoom, source);
  const start = Math.min(top, sourceTileZoom(Math.max(0, fromZoom), source));
  const at = (z: number, tiles: () => TileId[]) => (z >= start ? tiles() : []);
  const path: TileId[] = [];
  for (let z = start; z < top; z++) path.push(...blockAround(lng, lat, z));
  const ordered = [
    ...at(top - 6, () => blockAround(lng, lat, top - 6)),
    ...at(top - 3, () => blockAround(lng, lat, top - 3)),
    ...tilesAround(lng, lat, top, 1),
    ...at(top - 1, () => tilesAround(lng, lat, top - 1, 1)),
    ...path,
    ...at(top - 1, () => tilesAround(lng, lat, top - 1, 2)),
    ...at(top - 2, () => tilesAround(lng, lat, top - 2, 2)),
  ];
  const seen = new Set<string>();
  return ordered.filter(({ z, x, y }) => {
    const key = `${z}/${x}/${y}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function tileUrl(template: string, { z, x, y }: TileId): string {
  return template.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
}

export function tileUrls(source: TileSource, tiles: readonly TileId[]): string[] {
  const templates = source.tiles;
  return tiles.map((t, i) => tileUrl(templates[i % templates.length]!, t));
}

/** Round-robins several lists, keeping each one's order: [a1, b1, a2, b2, a3]. */
export function interleave<T>(lists: readonly (readonly T[])[]): T[] {
  const out: T[] = [];
  const longest = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < longest; i++) for (const l of lists) if (i < l.length) out.push(l[i]!);
  return out;
}

/**
 * Warms the browser's HTTP cache with `urls`, a few at a time, so MapLibre's own requests for them resolve without a
 * round trip. Requests match MapLibre's (CORS, same-origin credentials) so they share cache entries. Failures are
 * ignored: the map requests the tile itself and reports its own errors.
 */
export async function prefetchUrls(
  urls: readonly string[],
  { signal, concurrency = 6 }: { signal?: AbortSignal; concurrency?: number } = {},
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < urls.length && !signal?.aborted) {
      const url = urls[next++]!;
      try {
        const res = await fetch(url, { mode: "cors", credentials: "same-origin", signal });
        await res.arrayBuffer();
      } catch {
        // Aborted or offline; the map will try again when it needs the tile.
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, urls.length) }, worker));
}
