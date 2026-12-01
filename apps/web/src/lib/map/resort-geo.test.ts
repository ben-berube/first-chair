import type { GeoManifest } from "@firstchair/geo";
import { describe, expect, it, vi } from "vitest";

import { createGeoLoader } from "./resort-geo";

const AREA = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: { name: "Copper Mountain" },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [-106.2, 39.45],
            [-106.12, 39.45],
            [-106.12, 39.51],
            [-106.2, 39.45],
          ],
        ],
      },
    },
  ],
};

function manifest(baseUrl: string | null): GeoManifest {
  const files = {
    area: "geo/b1/copper-mountain/area.geojson",
    runs: "geo/b1/copper-mountain/runs.geojson",
    lifts: "geo/b1/copper-mountain/lifts.geojson",
    summary: "geo/b1/copper-mountain/summary.json",
  };
  return {
    version: 1,
    build: "b1",
    generatedAt: "2026-12-01T00:00:00Z",
    baseUrl,
    source: { builtAt: "2026-12-01T00:00:00Z", osmDataTimestamp: null, downloadedAt: "x" },
    attribution: "© OpenStreetMap contributors (ODbL), OpenSkiMap",
    resorts: {
      "copper-mountain": { build: "b1", skiAreaIds: ["a"], runs: 1, lifts: 1, files },
    },
  };
}

function fakeFetch(routes: Record<string, unknown>) {
  return vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    return url in routes
      ? new Response(JSON.stringify(routes[url]), { status: 200 })
      : new Response("missing", { status: 404 });
  }) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
}

describe("createGeoLoader", () => {
  it("returns null without a manifest URL and never fetches", async () => {
    const f = fakeFetch({});
    const loader = createGeoLoader(undefined, f);
    expect(await loader.file("copper-mountain", "area")).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });

  it("loads a resort file from the Blob base URL and caches it", async () => {
    const f = fakeFetch({
      "https://blob.example/geo/manifest.json": manifest("https://blob.example/"),
      "https://blob.example/geo/b1/copper-mountain/area.geojson": AREA,
    });
    const loader = createGeoLoader("https://blob.example/geo/manifest.json", f);
    expect(await loader.file("copper-mountain", "area")).toEqual(AREA);
    await loader.file("copper-mountain", "area");
    expect(f).toHaveBeenCalledTimes(2);
  });

  it("resolves paths next to a local manifest with no base URL", async () => {
    const f = fakeFetch({
      "http://localhost:3000/geo-data/manifest.json": manifest(null),
      "http://localhost:3000/geo-data/geo/b1/copper-mountain/area.geojson": AREA,
    });
    const loader = createGeoLoader("http://localhost:3000/geo-data/manifest.json", f);
    expect(await loader.file("copper-mountain", "area")).toEqual(AREA);
  });

  it("returns null for unknown resorts, bad manifests, and failed files", async () => {
    const good = createGeoLoader(
      "https://blob.example/m.json",
      fakeFetch({ "https://blob.example/m.json": manifest("https://blob.example/") }),
    );
    expect(await good.file("vail", "area")).toBeNull();
    expect(await good.file("copper-mountain", "area")).toBeNull();

    const bad = createGeoLoader(
      "https://blob.example/m.json",
      fakeFetch({ "https://blob.example/m.json": { version: 2 } }),
    );
    expect(await bad.manifest()).toBeNull();
    expect(await bad.file("copper-mountain", "area")).toBeNull();
  });
});
