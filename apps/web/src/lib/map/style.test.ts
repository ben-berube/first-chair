import { RESORTS } from "@firstchair/resorts";
import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";
import { describe, expect, it } from "vitest";

import { resolveMapProviders } from "./providers";
import {
  backgroundFor,
  buildTerrainStyle,
  GLOBE_PROJECTION,
  hillshadeFor,
  hillshadePaint,
  imageryPaint,
  LAYER,
  lightForSun,
  MERCATOR_FROM_ZOOM,
  MODE_LAYERS,
  modeVisibility,
  skyFor,
  skyForSun,
  SOURCE,
  SPRUCE,
  TERRAIN_EXAGGERATION,
} from "./style";
import { VIEW_MODES } from "./view-mode";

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
      for (const mode of VIEW_MODES) {
        const s = buildTerrainStyle({
          providers: resolveMapProviders(env),
          sun,
          mode,
          contourTiles: "dem-contour://{z}/{x}/{y}?thresholds=11*100*500",
        });
        expect(validateStyleMin(s).map((e) => e.message)).toEqual([]);
      }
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
  });

  it("opens in tactical with only satellite imagery and hillshade visible", () => {
    const visible = style.layers.filter((l) => l.layout?.visibility !== "none").map((l) => l.id);
    expect(visible).toEqual(["background", "imagery", "hillshade"]);
  });

  it("draws contours only when given a contour tile URL", () => {
    expect(style.sources[SOURCE.contours]).toBeUndefined();
    expect(style.layers.some((l) => l.id === LAYER.contoursMajor)).toBe(false);
    const s = buildTerrainStyle({
      providers: resolveMapProviders({}),
      sun: NOON,
      mode: "wireframe",
      contourTiles: "dem-contour://{z}/{x}/{y}",
    });
    expect(s.sources[SOURCE.contours]).toMatchObject({ type: "vector" });
    const visible = s.layers.filter((l) => l.layout?.visibility !== "none").map((l) => l.id);
    expect(visible).toEqual([
      "background",
      LAYER.hillshade,
      LAYER.contourGlow,
      LAYER.contoursMinor,
      LAYER.contoursMajor,
    ]);
  });

  it("includes a sky and sun light", () => {
    expect(style.sky?.["sky-color"]).toBeDefined();
    expect(style.light?.position).toEqual([1.5, 180, 45]);
  });

  it("attributes imagery, terrain, and landcover once each", () => {
    const attributions = Object.values(style.sources)
      .map((s) => ("attribution" in s ? s.attribution : undefined))
      .filter(Boolean);
    expect(attributions).toHaveLength(3);
    expect(attributions.some((a) => a?.includes("OpenStreetMap"))).toBe(true);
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

describe("view modes", () => {
  it("shows each mode's layers and hides every other mode layer", () => {
    for (const mode of VIEW_MODES) {
      const visibility = new Map(modeVisibility(mode));
      for (const [id, v] of visibility) {
        expect(v).toBe(MODE_LAYERS[mode].includes(id) ? "visible" : "none");
      }
      for (const id of MODE_LAYERS[mode]) expect(visibility.get(id)).toBe("visible");
    }
  });

  it("starts every mode layer hidden except the opening mode's", () => {
    const s = buildTerrainStyle({ providers: resolveMapProviders({}), sun: NOON, mode: "alpine" });
    const visible = s.layers.filter((l) => l.layout?.visibility !== "none").map((l) => l.id);
    expect(visible).toEqual(["background", ...MODE_LAYERS.alpine]);
  });

  it("paints alpine forest in spruce over snow, under an azure sky", () => {
    const s = buildTerrainStyle({ providers: resolveMapProviders({}), sun: NOON, mode: "alpine" });
    const forest = s.layers.find((l) => l.id === LAYER.forest);
    expect(forest).toMatchObject({ type: "fill", paint: { "fill-color": SPRUCE } });
    expect(SPRUCE).toBe("#1f3a2e");
    expect(backgroundFor("alpine")).not.toBe(backgroundFor("tactical"));
    const sky = skyFor("alpine", NIGHT)["sky-color"] as string;
    const [r, , b] = [1, 3, 5].map((i) => Number.parseInt(sky.slice(i, i + 2), 16));
    expect(b).toBeGreaterThan(r! + 80);
  });

  it("shades alpine relief Imhof-style: several lights, ivory highlights, cobalt shadows", () => {
    const shade = alpineHillshade(LAYER.alpineShade);
    expect(shade.paint?.["hillshade-method"]).toBe("multidirectional");
    // #FFFDF7 ivory and #4E6E9A cobalt, as the key light's colors.
    expect(JSON.stringify(shade.paint?.["hillshade-highlight-color"])).toContain(
      "rgba(255, 253, 247",
    );
    expect(JSON.stringify(shade.paint?.["hillshade-shadow-color"])).toContain("rgba(78, 110, 154");
  });

  it("keeps tactical's sky and hillshade on the sun, and darkens the wireframe's", () => {
    expect(skyFor("tactical", NOON)).toEqual(skyForSun(NOON));
    expect(hillshadeFor("tactical", NOON)).toEqual(hillshadePaint(NOON));
    expect(skyFor("wireframe", NOON)["sky-color"]).toBe(skyFor("wireframe", NIGHT)["sky-color"]);
    expect(backgroundFor("wireframe")).toBe("#080a0f");
  });

  it("reserves cyan for focus and the route", () => {
    for (const mode of VIEW_MODES) {
      const json = JSON.stringify(
        buildTerrainStyle({ providers: resolveMapProviders({}), sun: NOON, mode }),
      );
      expect(json.toLowerCase()).not.toContain("#26b5ce");
    }
  });
});

function alpineHillshade(id: string) {
  const layer = buildTerrainStyle({
    providers: resolveMapProviders({}),
    sun: NOON,
    mode: "alpine",
  }).layers.find((l) => l.id === id);
  if (!layer || layer.type !== "hillshade") throw new Error(`no hillshade layer ${id}`);
  return layer;
}
