import { afterEach, describe, expect, it, vi } from "vitest";

import {
  flyInTiles,
  interleave,
  prefetchUrls,
  sourceTileZoom,
  tilesAround,
  tileUrls,
  tileXY,
  type TileSource,
} from "./tile-prefetch";

const COPPER = {
  center: [-106.155, 39.47] as [number, number],
  zoom: 12.9,
  pitch: 72,
  bearing: 150,
};
const IMAGERY: TileSource = { tiles: ["https://img/{z}/{y}/{x}"], tileSize: 256, maxzoom: 19 };
const TERRAIN: TileSource = {
  tiles: ["https://dem/{z}/{x}/{y}.png"],
  tileSize: 256,
  maxzoom: 15,
};

describe("tileXY", () => {
  it("matches the slippy-map scheme", () => {
    expect(tileXY(0, 0, 1)).toEqual([1, 1]);
    const [x, y] = tileXY(-106.155, 39.47, 13);
    expect([Math.floor(x), Math.floor(y)]).toEqual([1680, 3117]);
  });

  it("wraps longitude and clamps latitude", () => {
    expect(tileXY(360, 0, 2)[0]).toBeCloseTo(tileXY(0, 0, 2)[0], 9);
    expect(tileXY(0, 89.9, 2)[1]).toBeGreaterThanOrEqual(0);
    expect(tileXY(0, -89.9, 2)[1]).toBeLessThan(4);
  });
});

describe("sourceTileZoom", () => {
  it("draws 256 px tiles one zoom deeper, capped at the source's maxzoom", () => {
    expect(sourceTileZoom(12.9, IMAGERY)).toBe(14);
    expect(sourceTileZoom(14.6, TERRAIN)).toBe(15);
    expect(sourceTileZoom(12.9, { tileSize: 512, maxzoom: 22 })).toBe(13);
  });
});

describe("tilesAround", () => {
  it("returns a full square, nearest first", () => {
    const tiles = tilesAround(-106.155, 39.47, 13, 1);
    expect(tiles).toHaveLength(9);
    expect(tiles[0]).toEqual({ z: 13, x: 1680, y: 3117 });
  });

  it("wraps across the antimeridian instead of leaving the world", () => {
    const tiles = tilesAround(179.99, 0, 4, 1);
    const xs = new Set(tiles.map((t) => t.x));
    expect(xs).toEqual(new Set([14, 15, 0]));
  });

  it("drops rows past the poles and duplicates on tiny zooms", () => {
    expect(tilesAround(0, 85, 1, 1).every((t) => t.y >= 0 && t.y < 2)).toBe(true);
    const z0 = tilesAround(0, 0, 0, 2);
    expect(z0).toEqual([{ z: 0, x: 0, y: 0 }]);
  });
});

describe("flyInTiles", () => {
  it("covers every zoom of the dive, then the area around the pose", () => {
    const tiles = flyInTiles(COPPER, IMAGERY, 1.35);
    const zooms = new Set(tiles.map((t) => t.z));
    expect(Math.min(...zooms)).toBe(2);
    expect(Math.max(...zooms)).toBe(14);
    for (let z = 2; z <= 14; z++) expect(zooms.has(z)).toBe(true);
    expect(tiles.filter((t) => t.z === 14)).toHaveLength(9);
    expect(tiles.filter((t) => t.z === 13)).toHaveLength(25);
  });

  it("asks for coarse parents, then the tiles on screen at arrival, before the rest of the path", () => {
    const tiles = flyInTiles(COPPER, IMAGERY, 1.35);
    expect(tiles.slice(0, 8).map((t) => t.z)).toEqual([8, 8, 8, 8, 11, 11, 11, 11]);
    expect(tiles.slice(8, 17).every((t) => t.z === 14)).toBe(true);
    expect(tiles.slice(17, 26).every((t) => t.z === 13)).toBe(true);
    expect(new Set(tiles.map((t) => `${t.z}/${t.x}/${t.y}`)).size).toBe(tiles.length);
  });

  it("stops at the source's maxzoom", () => {
    const tiles = flyInTiles({ ...COPPER, zoom: 15 }, TERRAIN, 1);
    expect(Math.max(...tiles.map((t) => t.z))).toBe(15);
  });

  it("stays a few hundred requests at most, so it never competes with the map", () => {
    expect(flyInTiles(COPPER, IMAGERY, 0).length).toBeLessThan(120);
  });
});

describe("tileUrls and interleave", () => {
  it("fills each template and round-robins the sources", () => {
    const urls = tileUrls(IMAGERY, [{ z: 1, x: 2, y: 3 }]);
    expect(urls).toEqual(["https://img/1/3/2"]);
    expect(interleave([["a1", "a2", "a3"], ["b1"]])).toEqual(["a1", "b1", "a2", "a3"]);
  });
});

describe("prefetchUrls", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("fetches every url like MapLibre does and swallows failures", async () => {
    const seen: [string, RequestInit | undefined][] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        seen.push([url, init]);
        if (url.endsWith("bad")) throw new Error("offline");
        return new Response("tile");
      }),
    );
    await prefetchUrls(["a", "bad", "c"], { concurrency: 2 });
    expect(seen.map(([u]) => u).sort()).toEqual(["a", "bad", "c"]);
    expect(seen[0]![1]).toMatchObject({ mode: "cors", credentials: "same-origin" });
  });

  it("stops starting requests once aborted", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn(async () => {
      controller.abort();
      return new Response("tile");
    });
    vi.stubGlobal("fetch", fetchMock);
    await prefetchUrls(["a", "b", "c"], { concurrency: 1, signal: controller.signal });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
