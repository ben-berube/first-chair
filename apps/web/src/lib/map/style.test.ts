import { RESORTS } from "@firstchair/resorts";
import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import { describe, expect, it } from "vitest";

import { resolveMapProviders } from "./providers";
import {
  buildTerrainStyle,
  GLOBE_PROJECTION,
  imageryPaint,
  lightForSun,
  MERCATOR_FROM_ZOOM,
  skyForSun,
  SOURCE,
  TERRAIN_EXAGGERATION,
} from "./style";

const NOON = { azimuth: 180, altitude: 45 };
const NIGHT = { azimuth: 0, altitude: -40 };

describe("buildTerrainStyle", () => {
  const style = buildTerrainStyle({ providers: resolveMapProviders({}), sun: NOON });

  it.each([
    ["no keys", {}],
    ["Mapbox", { mapboxToken: "pk.test" }],
    ["MapTiler", { maptilerKey: "k", imagery: "maptiler" }],
  ])("passes MapLibre style validation (%s)", (_, env) => {
    for (const sun of [NOON, NIGHT, { azimuth: 250, altitude: 4 }]) {
      const s = buildTerrainStyle({ providers: resolveMapProviders(env), sun });
      expect(validateStyleMin(s).map((e) => e.message)).toEqual([]);
    }
  });

  it("is a globe from afar that is fully flat Mercator at every resort camera", () => {
    expect(style.projection).toEqual(GLOBE_PROJECTION);
    expect(GLOBE_PROJECTION.type).toEqual([
      "interpolate",
      ["linear"],
      ["zoom"],
      MERCATOR_FROM_ZOOM - 2,
      "vertical-perspective",
      MERCATOR_FROM_ZOOM,
      "mercator",
    ]);
    const closest = Math.min(...RESORTS.map((r) => r.camera.zoom));
    expect(closest).toBeGreaterThanOrEqual(MERCATOR_FROM_ZOOM);
  });

  it("drapes satellite imagery on Terrarium raster-dem terrain at 1.3x", () => {
    expect(TERRAIN_EXAGGERATION).toBe(1.3);
    expect(style.terrain).toEqual({ source: SOURCE.terrain, exaggeration: 1.3 });
    expect(style.sources[SOURCE.terrain]).toMatchObject({
      type: "raster-dem",
      encoding: "terrarium",
    });
    expect(style.sources[SOURCE.imagery]).toMatchObject({ type: "raster" });
    expect(style.layers.map((l) => l.id)).toEqual(["background", "imagery", "hillshade"]);
  });

  it("includes a sky and sun light", () => {
    expect(style.sky?.["sky-color"]).toBeDefined();
    expect(style.light?.position).toEqual([1.5, 180, 45]);
  });

  it("attributes imagery and terrain once each", () => {
    const attributions = Object.values(style.sources)
      .map((s) => ("attribution" in s ? s.attribution : undefined))
      .filter(Boolean);
    expect(attributions).toHaveLength(2);
  });

  it("accepts a custom exaggeration", () => {
    const s = buildTerrainStyle({ providers: resolveMapProviders({}), sun: NOON, exaggeration: 2 });
    expect(s.terrain?.exaggeration).toBe(2);
  });
});

describe("sun-driven atmosphere", () => {
  it("is blue by day and near-black at night", () => {
    expect(skyForSun(NOON)["sky-color"]).toBe("#5c9be0");
    expect(skyForSun(NIGHT)["sky-color"]).toBe("#05080f");
  });

  it("warms the horizon at golden hour", () => {
    const horizon = skyForSun({ azimuth: 250, altitude: 6 })["horizon-color"] as string;
    const [r, , b] = [1, 3, 5].map((i) => Number.parseInt(horizon.slice(i, i + 2), 16));
    expect(r).toBeGreaterThan(b!);
  });

  it("interpolates smoothly between keys", () => {
    const a = imageryPaint({ azimuth: 0, altitude: 10 })["raster-brightness-max"] as number;
    const b = imageryPaint({ azimuth: 0, altitude: 12 })["raster-brightness-max"] as number;
    expect(b).toBeGreaterThan(a);
    expect(b - a).toBeLessThan(0.05);
  });

  it("dims imagery at night without blacking it out", () => {
    const night = imageryPaint(NIGHT)["raster-brightness-max"] as number;
    expect(night).toBeGreaterThan(0.4);
    expect(night).toBeLessThan(imageryPaint(NOON)["raster-brightness-max"] as number);
  });

  it("clamps the light below the horizon", () => {
    expect(lightForSun(NIGHT).position).toEqual([1.5, 0, 90]);
  });
});
