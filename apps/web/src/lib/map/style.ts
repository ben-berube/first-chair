import type {
  BackgroundLayerSpecification,
  ColorReliefLayerSpecification,
  ExpressionSpecification,
  FillLayerSpecification,
  HillshadeLayerSpecification,
  LayerSpecification,
  LightSpecification,
  LineLayerSpecification,
  ProjectionSpecification,
  RasterLayerSpecification,
  SkySpecification,
  SourceSpecification,
  StyleSpecification,
  TerrainSpecification,
} from "maplibre-gl";

import { LANDCOVER_TILES, type MapProviders } from "./providers";
import type { SunPosition } from "./sun";
import { DEFAULT_VIEW_MODE, type ViewMode } from "./view-mode";

export const TERRAIN_EXAGGERATION = 1.3;
export const EXAGGERATION_RANGE = { min: 0.5, max: 3, step: 0.1 } as const;

export const SOURCE = {
  imagery: "imagery",
  terrain: "terrain-dem",
  hillshade: "hillshade-dem",
  contours: "contours",
  landcover: "landcover",
  trails: "trails",
} as const;

export const LAYER = {
  background: "background",
  imagery: "imagery",
  relief: "alpine-relief",
  hillshade: "hillshade",
  alpineShade: "alpine-shade",
  forestShadow: "alpine-forest-shadow",
  forest: "alpine-forest",
  forestTrees: "alpine-forest-trees",
  trailAreas: "alpine-trail-areas",
  trailCuts: "alpine-trail-cuts",
  contourGlow: "contours-glow",
  contoursMinor: "contours-minor",
  contoursMajor: "contours-major",
} as const;

export type ModeLayerId = Exclude<(typeof LAYER)[keyof typeof LAYER], typeof LAYER.background>;

/** The style layers each look draws; everything else is hidden, so its tiles stop loading. */
export const MODE_LAYERS: Record<ViewMode, readonly ModeLayerId[]> = {
  tactical: [LAYER.imagery, LAYER.hillshade],
  alpine: [
    LAYER.relief,
    LAYER.alpineShade,
    LAYER.forestShadow,
    LAYER.forest,
    LAYER.forestTrees,
    LAYER.trailAreas,
    LAYER.trailCuts,
  ],
  wireframe: [LAYER.hillshade, LAYER.contourGlow, LAYER.contoursMinor, LAYER.contoursMajor],
};

const MODE_LAYER_IDS: readonly ModeLayerId[] = [...new Set(Object.values(MODE_LAYERS).flat())];

/** Visibility of every mode layer for `mode`. */
export function modeVisibility(mode: ViewMode): [ModeLayerId, "visible" | "none"][] {
  const on = new Set(MODE_LAYERS[mode]);
  return MODE_LAYER_IDS.map((id) => [id, on.has(id) ? "visible" : "none"]);
}

const BACKGROUND = "#080a0f";

/** Snow, for the gaps before relief tiles arrive. */
const ALPINE_BACKGROUND = "#f3f0e8";

export function backgroundFor(mode: ViewMode): string {
  return mode === "alpine" ? ALPINE_BACKGROUND : BACKGROUND;
}

/** Name of the tree-stipple image the alpine forest fill repeats; added on demand by the map. */
export const TREE_PATTERN = "alpine-trees";

/** Zoom at which the globe has fully flattened. Every registry camera sits at zoom 11 or closer. */
export const MERCATOR_FROM_ZOOM = 10;

/** A globe while the planet is in view, flattening so resort views render exactly as in plain Mercator. */
export const GLOBE_PROJECTION: ProjectionSpecification = {
  type: [
    "interpolate",
    ["linear"],
    ["zoom"],
    MERCATOR_FROM_ZOOM - 2,
    "vertical-perspective",
    MERCATOR_FROM_ZOOM,
    "mercator",
  ],
};

type Rgb = [number, number, number];

const hex = (c: string): Rgb => {
  const n = Number.parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

const toHex = ([r, g, b]: Rgb) =>
  `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

type SkyKey = { altitude: number; sky: string; horizon: string; fog: string; brightness: number };

/** Night, civil twilight, golden hour, and full day, keyed by sun altitude in degrees. */
const SKY_KEYS: readonly SkyKey[] = [
  { altitude: -12, sky: "#05080f", horizon: "#141d30", fog: "#0d1422", brightness: 0.5 },
  { altitude: -3, sky: "#16223d", horizon: "#5b4a6b", fog: "#3a3a52", brightness: 0.62 },
  { altitude: 6, sky: "#3d6aa8", horizon: "#f0b07a", fog: "#d8b394", brightness: 0.85 },
  { altitude: 20, sky: "#5c9be0", horizon: "#d6e6f5", fog: "#d4e1ee", brightness: 1 },
];

function skyKeyAt(altitude: number): Omit<SkyKey, "altitude"> {
  const first = SKY_KEYS[0]!;
  const last = SKY_KEYS[SKY_KEYS.length - 1]!;
  if (altitude <= first.altitude) return first;
  if (altitude >= last.altitude) return last;
  const i = SKY_KEYS.findIndex((k) => k.altitude > altitude);
  const a = SKY_KEYS[i - 1]!;
  const b = SKY_KEYS[i]!;
  const t = (altitude - a.altitude) / (b.altitude - a.altitude);
  const mix = (x: string, y: string) => {
    const [p, q] = [hex(x), hex(y)];
    return toHex([lerp(p[0], q[0], t), lerp(p[1], q[1], t), lerp(p[2], q[2], t)]);
  };
  return {
    sky: mix(a.sky, b.sky),
    horizon: mix(a.horizon, b.horizon),
    fog: mix(a.fog, b.fog),
    brightness: lerp(a.brightness, b.brightness, t),
  };
}

const ATMOSPHERE_BLEND: SkySpecification["atmosphere-blend"] = [
  "interpolate",
  ["linear"],
  ["zoom"],
  0,
  1,
  10,
  1,
  12,
  0,
];

/** MapLibre's sky has no sun parameter, so the sun drives its colors: blue by day, warm at golden hour, navy at night. */
export function skyForSun(sun: SunPosition): SkySpecification {
  const k = skyKeyAt(sun.altitude);
  return {
    "sky-color": k.sky,
    "horizon-color": k.horizon,
    "fog-color": k.fog,
    "sky-horizon-blend": 0.6,
    "horizon-fog-blend": 0.5,
    "fog-ground-blend": 0.85,
    "atmosphere-blend": ATMOSPHERE_BLEND,
  };
}

/** Crisp azure overhead, pale at the horizon, with cool haze that fades distant ridges the way Berann painted them. */
const ALPINE_SKY: SkySpecification = {
  "sky-color": "#3f86d8",
  "horizon-color": "#dbe9f6",
  "fog-color": "#c3d5ea",
  "sky-horizon-blend": 0.7,
  "horizon-fog-blend": 0.55,
  "fog-ground-blend": 0.5,
  "atmosphere-blend": ATMOSPHERE_BLEND,
};

/** An obsidian void warmed by a faint plum horizon, so the mesh glows against something other than flat black. */
const WIREFRAME_SKY: SkySpecification = {
  "sky-color": "#05070c",
  "horizon-color": "#2a1d33",
  "fog-color": "#100d17",
  "sky-horizon-blend": 0.75,
  "horizon-fog-blend": 0.6,
  "fog-ground-blend": 0.75,
  "atmosphere-blend": ATMOSPHERE_BLEND,
};

/** Tactical follows the real sun; the painted and CAD looks keep their own fixed light. */
export function skyFor(mode: ViewMode, sun: SunPosition): SkySpecification {
  switch (mode) {
    case "tactical":
      return skyForSun(sun);
    case "alpine":
      return ALPINE_SKY;
    case "wireframe":
      return WIREFRAME_SKY;
    default: {
      const unreachable: never = mode;
      throw new Error(`unknown view mode ${String(unreachable)}`);
    }
  }
}

/** Lights extruded geometry from the sun; polar angle 0 is straight overhead. */
export function lightForSun(sun: SunPosition): LightSpecification {
  return {
    anchor: "map",
    position: [1.5, sun.azimuth, Math.min(90, Math.max(0, 90 - sun.altitude))],
    intensity: 0.4,
  };
}

export function imageryPaint(sun: SunPosition): NonNullable<RasterLayerSpecification["paint"]> {
  const { brightness } = skyKeyAt(sun.altitude);
  return {
    "raster-brightness-max": brightness,
    "raster-saturation": lerp(-0.35, 0.05, Math.min(1, Math.max(0, (sun.altitude + 6) / 26))),
    "raster-contrast": 0.05,
    "raster-fade-duration": 200,
  };
}

/** A faint hillshade lit from the real sun so ridgelines read even where the imagery is flat. */
export function hillshadePaint(
  sun: SunPosition,
): NonNullable<HillshadeLayerSpecification["paint"]> {
  return {
    "hillshade-method": "standard",
    "hillshade-illumination-anchor": "map",
    "hillshade-illumination-direction": sun.azimuth,
    "hillshade-illumination-altitude": Math.min(60, Math.max(10, sun.altitude)),
    "hillshade-exaggeration": 0.22,
    "hillshade-shadow-color": "rgba(6, 14, 32, 0.9)",
    "hillshade-highlight-color": "rgba(255, 248, 235, 0.35)",
    "hillshade-accent-color": "rgba(6, 14, 32, 0.4)",
  };
}

/** Just enough relief in the void that the mountain's mass reads behind the mesh. */
const WIREFRAME_HILLSHADE: NonNullable<HillshadeLayerSpecification["paint"]> = {
  "hillshade-method": "standard",
  "hillshade-illumination-anchor": "viewport",
  "hillshade-illumination-direction": 315,
  "hillshade-illumination-altitude": 35,
  "hillshade-exaggeration": 0.4,
  "hillshade-shadow-color": "rgba(0, 0, 0, 0.85)",
  "hillshade-highlight-color": "rgba(128, 132, 178, 0.14)",
  "hillshade-accent-color": "rgba(0, 0, 0, 0.4)",
};

/** The shared hillshade layer: sun-lit over the satellite, a ghost of relief under the wireframe. */
export function hillshadeFor(
  mode: ViewMode,
  sun: SunPosition,
): NonNullable<HillshadeLayerSpecification["paint"]> {
  return mode === "wireframe" ? WIREFRAME_HILLSHADE : hillshadePaint(sun);
}

/**
 * Imhof's shaded-relief palette: a warm ivory key light from the upper left, a softer warm bounce from the west, and a
 * cool fill from the north, each with cobalt shadows. Anchored to the viewport so every slope reads at any bearing.
 */
export const ALPINE_SHADE: NonNullable<HillshadeLayerSpecification["paint"]> = {
  "hillshade-method": "multidirectional",
  "hillshade-illumination-anchor": "viewport",
  "hillshade-illumination-direction": [315, 255, 20],
  "hillshade-illumination-altitude": [38, 28, 50],
  "hillshade-highlight-color": [
    "rgba(255, 253, 247, 0.9)",
    "rgba(255, 228, 196, 0.32)",
    "rgba(255, 255, 255, 0)",
  ],
  "hillshade-shadow-color": [
    "rgba(78, 110, 154, 0.9)",
    "rgba(64, 92, 142, 0.45)",
    "rgba(96, 124, 172, 0.3)",
  ],
  "hillshade-exaggeration": 0.7,
};

/** Snow from valley to summit, cream low and brilliant white high, so the hillshade alone carries the form. */
const ALPINE_RELIEF: NonNullable<ColorReliefLayerSpecification["paint"]> = {
  "color-relief-color": [
    "interpolate",
    ["linear"],
    ["elevation"],
    -100,
    "#e6e1d6",
    800,
    "#eeeae0",
    2000,
    "#f5f2ea",
    3200,
    "#faf8f3",
    4500,
    "#ffffff",
  ],
};

/** Deep spruce, the color Niehues paints evergreen stands in. */
export const SPRUCE = "#1f3a2e";

const TRAIL_SNOW = "#fdfaf2";

/**
 * Line width in pixels for a ground width in meters, at a mid latitude. MapLibre's zoom z shows 78,271.5 m per
 * pixel at the equator over 2^z, and line widths scale exponentially with zoom.
 */
function metersWide(m: number): ExpressionSpecification {
  const pxAtZ10 = (m * 1024) / (78_271.5 * Math.SQRT1_2);
  return ["interpolate", ["exponential", 2], ["zoom"], 10, pxAtZ10, 18, pxAtZ10 * 256];
}

const WOOD: FillLayerSpecification["filter"] = ["==", ["get", "class"], "wood"];

const CONTOUR_MAJOR: LineLayerSpecification["filter"] = [">", ["get", "level"], 0];
const CONTOUR_MINOR: LineLayerSpecification["filter"] = ["==", ["get", "level"], 0];

/** Pale periwinkle rather than pure cyan, which the HUD reserves for focus and the Jarvis route. */
const CONTOUR_COLOR = "#c7cdf0";

const visibility = (mode: ViewMode, id: ModeLayerId) =>
  MODE_LAYERS[mode].includes(id) ? ("visible" as const) : ("none" as const);

function alpineLayers(mode: ViewMode): LayerSpecification[] {
  return [
    {
      id: LAYER.forestShadow,
      type: "fill",
      source: SOURCE.landcover,
      "source-layer": "landcover",
      filter: WOOD,
      layout: { visibility: visibility(mode, LAYER.forestShadow) },
      paint: {
        "fill-color": "#3f5f8f",
        "fill-opacity": 0.22,
        "fill-translate": [3, 3],
        "fill-translate-anchor": "viewport",
        "fill-antialias": false,
      },
    },
    {
      id: LAYER.forest,
      type: "fill",
      source: SOURCE.landcover,
      "source-layer": "landcover",
      filter: WOOD,
      layout: { visibility: visibility(mode, LAYER.forest) },
      paint: { "fill-color": SPRUCE, "fill-opacity": 0.3, "fill-antialias": false },
    },
    {
      id: LAYER.forestTrees,
      type: "fill",
      source: SOURCE.landcover,
      "source-layer": "landcover",
      filter: WOOD,
      layout: { visibility: visibility(mode, LAYER.forestTrees) },
      paint: { "fill-pattern": TREE_PATTERN, "fill-antialias": false },
    },
    {
      id: LAYER.trailAreas,
      type: "fill",
      source: SOURCE.trails,
      filter: ["==", ["geometry-type"], "Polygon"],
      layout: { visibility: visibility(mode, LAYER.trailAreas) },
      paint: { "fill-color": TRAIL_SNOW, "fill-opacity": 0.92 },
    },
    {
      id: LAYER.trailCuts,
      type: "line",
      source: SOURCE.trails,
      filter: ["==", ["geometry-type"], "LineString"],
      layout: {
        visibility: visibility(mode, LAYER.trailCuts),
        "line-cap": "round",
        "line-join": "round",
      },
      paint: { "line-color": TRAIL_SNOW, "line-width": metersWide(38), "line-blur": 1 },
    },
  ];
}

function contourLayers(mode: ViewMode): LayerSpecification[] {
  return [
    {
      id: LAYER.contourGlow,
      type: "line",
      source: SOURCE.contours,
      "source-layer": "contours",
      filter: CONTOUR_MAJOR,
      layout: { visibility: visibility(mode, LAYER.contourGlow), "line-join": "round" },
      paint: { "line-color": CONTOUR_COLOR, "line-width": 4, "line-blur": 3, "line-opacity": 0.16 },
    },
    {
      id: LAYER.contoursMinor,
      type: "line",
      source: SOURCE.contours,
      "source-layer": "contours",
      filter: CONTOUR_MINOR,
      layout: { visibility: visibility(mode, LAYER.contoursMinor), "line-join": "round" },
      paint: { "line-color": CONTOUR_COLOR, "line-width": 0.6, "line-opacity": 0.28 },
    },
    {
      id: LAYER.contoursMajor,
      type: "line",
      source: SOURCE.contours,
      "source-layer": "contours",
      filter: CONTOUR_MAJOR,
      layout: { visibility: visibility(mode, LAYER.contoursMajor), "line-join": "round" },
      paint: { "line-color": CONTOUR_COLOR, "line-width": 1.1, "line-opacity": 0.7 },
    },
  ];
}

export function terrainSpec(exaggeration = TERRAIN_EXAGGERATION): TerrainSpecification {
  return { source: SOURCE.terrain, exaggeration };
}

const EMPTY_GEOJSON = { type: "FeatureCollection" as const, features: [] };

/**
 * Raster-dem terrain with every look's layers: satellite (tactical), painted relief, forest, and trail cuts (alpine),
 * and contours (wireframe). Only `mode`'s layers start visible. Runs and lifts are added on top later.
 */
export function buildTerrainStyle({
  providers,
  sun,
  exaggeration = TERRAIN_EXAGGERATION,
  mode = DEFAULT_VIEW_MODE,
  contourTiles,
}: {
  providers: MapProviders;
  sun: SunPosition;
  exaggeration?: number;
  mode?: ViewMode;
  /** maplibre-contour's tile URL; without it the wireframe has no contour lines. */
  contourTiles?: string;
}): StyleSpecification {
  const { imagery, terrain } = providers;
  const dem = {
    type: "raster-dem" as const,
    tiles: terrain.tiles,
    tileSize: terrain.tileSize,
    maxzoom: terrain.maxzoom,
    encoding: terrain.encoding,
  };
  const sources: Record<string, SourceSpecification> = {
    [SOURCE.imagery]: {
      type: "raster",
      tiles: imagery.tiles,
      tileSize: imagery.tileSize,
      maxzoom: imagery.maxzoom,
      attribution: imagery.attribution,
    },
    [SOURCE.terrain]: { ...dem, attribution: terrain.attribution },
    // A second source over the same tiles: MapLibre renders hillshade and terrain more reliably from separate sources.
    [SOURCE.hillshade]: dem,
    [SOURCE.landcover]: {
      type: "vector",
      url: LANDCOVER_TILES.url,
      attribution: LANDCOVER_TILES.attribution,
    },
    [SOURCE.trails]: { type: "geojson", data: EMPTY_GEOJSON },
  };
  if (contourTiles) {
    sources[SOURCE.contours] = { type: "vector", tiles: [contourTiles], maxzoom: 15 };
  }
  const background: BackgroundLayerSpecification = {
    id: LAYER.background,
    type: "background",
    paint: { "background-color": backgroundFor(mode) },
  };
  return {
    version: 8,
    name: "FirstChair terrain",
    sources,
    layers: [
      background,
      {
        id: LAYER.imagery,
        type: "raster",
        source: SOURCE.imagery,
        layout: { visibility: visibility(mode, LAYER.imagery) },
        paint: imageryPaint(sun),
      },
      {
        id: LAYER.relief,
        type: "color-relief",
        source: SOURCE.hillshade,
        layout: { visibility: visibility(mode, LAYER.relief) },
        paint: ALPINE_RELIEF,
      },
      {
        id: LAYER.hillshade,
        type: "hillshade",
        source: SOURCE.hillshade,
        layout: { visibility: visibility(mode, LAYER.hillshade) },
        paint: hillshadeFor(mode, sun),
      },
      {
        id: LAYER.alpineShade,
        type: "hillshade",
        source: SOURCE.hillshade,
        layout: { visibility: visibility(mode, LAYER.alpineShade) },
        paint: ALPINE_SHADE,
      },
      ...alpineLayers(mode),
      ...(contourTiles ? contourLayers(mode) : []),
    ],
    terrain: terrainSpec(exaggeration),
    projection: GLOBE_PROJECTION,
    sky: skyFor(mode, sun),
    light: lightForSun(sun),
  };
}
