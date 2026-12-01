import type {
  HillshadeLayerSpecification,
  LightSpecification,
  ProjectionSpecification,
  RasterLayerSpecification,
  SkySpecification,
  StyleSpecification,
  TerrainSpecification,
} from "maplibre-gl";

import type { MapProviders } from "./providers";
import type { SunPosition } from "./sun";

export const TERRAIN_EXAGGERATION = 1.3;
export const EXAGGERATION_RANGE = { min: 0.5, max: 3, step: 0.1 } as const;

export const SOURCE = {
  imagery: "imagery",
  terrain: "terrain-dem",
  hillshade: "hillshade-dem",
} as const;

export const LAYER = {
  background: "background",
  imagery: "imagery",
  hillshade: "hillshade",
} as const;

const BACKGROUND = "#080a0f";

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
    "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 10, 1, 12, 0],
  };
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

export function terrainSpec(exaggeration = TERRAIN_EXAGGERATION): TerrainSpecification {
  return { source: SOURCE.terrain, exaggeration };
}

/**
 * Satellite draped on raster-dem terrain, with sky and sun lighting, on a globe that flattens as the camera comes
 * down. Runs and lifts are added on top later.
 */
export function buildTerrainStyle({
  providers,
  sun,
  exaggeration = TERRAIN_EXAGGERATION,
}: {
  providers: MapProviders;
  sun: SunPosition;
  exaggeration?: number;
}): StyleSpecification {
  const { imagery, terrain } = providers;
  const dem = {
    type: "raster-dem" as const,
    tiles: terrain.tiles,
    tileSize: terrain.tileSize,
    maxzoom: terrain.maxzoom,
    encoding: terrain.encoding,
  };
  return {
    version: 8,
    name: "FirstChair terrain",
    sources: {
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
    },
    layers: [
      { id: LAYER.background, type: "background", paint: { "background-color": BACKGROUND } },
      { id: LAYER.imagery, type: "raster", source: SOURCE.imagery, paint: imageryPaint(sun) },
      {
        id: LAYER.hillshade,
        type: "hillshade",
        source: SOURCE.hillshade,
        paint: hillshadePaint(sun),
      },
    ],
    terrain: terrainSpec(exaggeration),
    projection: GLOBE_PROJECTION,
    sky: skyForSun(sun),
    light: lightForSun(sun),
  };
}
