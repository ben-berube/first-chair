import { describe, expect, it } from "vitest";

import { resolveMapProviders } from "./providers";

describe("resolveMapProviders", () => {
  it("defaults to Esri imagery and AWS Terrarium tiles with no keys", () => {
    const p = resolveMapProviders({});
    expect(p.imagery.id).toBe("esri");
    expect(p.terrain.id).toBe("aws");
    expect(p.terrain.encoding).toBe("terrarium");
    expect(p.terrain.tiles[0]).toBe(
      "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png",
    );
    expect(p.imagery.tiles[0]).toContain("World_Imagery/MapServer/tile/{z}/{y}/{x}");
    expect(p.warnings).toEqual([]);
  });

  it("credits both providers", () => {
    const p = resolveMapProviders({});
    expect(p.imagery.attribution).toContain("Esri");
    expect(p.terrain.attribution).toContain("Terrain Tiles");
  });

  it("swaps in Mapbox imagery and DEM when only a Mapbox token is set", () => {
    const p = resolveMapProviders({ mapboxToken: "pk.test" });
    expect(p.imagery.id).toBe("mapbox");
    expect(p.terrain.id).toBe("mapbox");
    expect(p.terrain.encoding).toBe("mapbox");
    expect(p.imagery.tiles[0]).toContain("access_token=pk.test");
  });

  it("prefers MapTiler DEM when a MapTiler key is set", () => {
    const p = resolveMapProviders({ maptilerKey: "k", mapboxToken: "pk.test" });
    expect(p.terrain.id).toBe("maptiler");
    expect(p.terrain.tiles[0]).toContain("key=k");
    expect(p.imagery.id).toBe("mapbox");
  });

  it("honours explicit provider choices", () => {
    const p = resolveMapProviders({ imagery: "MapTiler", terrain: "aws", maptilerKey: "k" });
    expect(p.imagery.id).toBe("maptiler");
    expect(p.terrain.id).toBe("aws");
  });

  it("falls back with a warning when a requested provider has no key or is unknown", () => {
    const p = resolveMapProviders({ imagery: "mapbox", terrain: "bing" });
    expect(p.imagery.id).toBe("esri");
    expect(p.terrain.id).toBe("aws");
    expect(p.warnings).toHaveLength(2);
  });

  it("treats blank env values as unset", () => {
    const p = resolveMapProviders({ imagery: " ", mapboxToken: "" });
    expect(p.imagery.id).toBe("esri");
    expect(p.warnings).toEqual([]);
  });
});
