import { LayerExtension, project, type Layer, type LayerProps, type Viewport } from "@deck.gl/core";
import { TerrainLayer } from "@deck.gl/geo-layers";
import type { DepthStop } from "@firstchair/weather/snow";

import type { DemTileSource } from "./providers";
import type { ViewMode } from "./view-mode";
import { decoderExaggeration, stableDecoder, TERRAIN_WORKER_PATH } from "./wireframe-terrain";

export const SNOW_LAYER_ID = "snow-tint";

/** Accumulation at which the tint is fully opaque. */
export const SNOW_FULL_CM = 45;
/** How much of the tint a forecast hour keeps: a model of a forecast is less certain than one of the past. */
export const FORECAST_CONFIDENCE = 0.6;
/**
 * Meters the tint rides above the ground. Its mesh is finer than the wireframe's, so it needs less than the wireframe
 * to stay above MapLibre's surface in concave valleys.
 */
export const SNOW_LIFT_M = 12;
/** Martini error tolerance in meters: fine enough that the tint follows gullies and ridgelines. */
const MESH_MAX_ERROR_M = 4;
const MAX_TILE_ZOOM = 13;
/** Meters per cell of the fine and coarse snow grain. */
const GRAIN_M = [6, 31] as const;
/** Common-space units per meter at the equator: 512 units around 40,075,016.686 m. */
const UNITS_PER_METER_AT_EQUATOR = 512 / 40_075_016.686;

type Rgb = [number, number, number];

/** The tint's color and strongest opacity in each look. Over the painted alpine relief, fresh snow reads as cool blue. */
export const SNOW_LOOK: Record<ViewMode, { color: Rgb; opacity: number }> = {
  tactical: { color: [248, 251, 255], opacity: 0.88 },
  alpine: { color: [176, 204, 240], opacity: 0.5 },
  wireframe: { color: [200, 216, 255], opacity: 0.35 },
};

/** What the tint draws: modeled accumulation by elevation at one moment. */
export type SnowScene = {
  /** Fixes the grain to the ground, so it doesn't swim as the camera moves. Any point near the resort. */
  origin: [number, number];
  /** Accumulation at base, mid, and summit, lowest first. */
  stops: readonly DepthStop[];
  /** The moment is in the forecast, so the tint is drawn at reduced confidence. */
  forecast: boolean;
};

/** Exactly three stops for the shader, lowest first: missing ones repeat the nearest, none means no snow. */
export function shaderStops(stops: readonly DepthStop[]): { elevations: Rgb; depths: Rgb } {
  const sorted = [...stops].sort((a, b) => a.elevationM - b.elevationM);
  if (sorted.length === 0) return { elevations: [0, 1, 2], depths: [0, 0, 0] };
  const pick = (i: number) => sorted[Math.min(sorted.length - 1, i)]!;
  const three = sorted.length >= 3 ? [sorted[0]!, sorted[1]!, sorted.at(-1)!] : [0, 1, 2].map(pick);
  return {
    elevations: three.map((s) => s.elevationM) as Rgb,
    depths: three.map((s) => s.depthCm) as Rgb,
  };
}

/** The tint's opacity in `mode` at `scene`'s confidence, scaled by the overlay's fade. */
export function snowOpacity(mode: ViewMode, scene: Pick<SnowScene, "forecast">, fade = 1): number {
  return SNOW_LOOK[mode].opacity * (scene.forecast ? FORECAST_CONFIDENCE : 1) * fade;
}

type SnowTintUniforms = {
  elevations: Rgb;
  depths: Rgb;
  color: Rgb;
  origin: [number, number];
  unitsPerMeter: number;
  liftM: number;
  exaggeration: number;
  fullCm: number;
  opacity: number;
};

/** Everything the shader needs except where the resort sits in common space, which comes from the viewport. */
export type SnowTintProps = {
  snowTint:
    (Omit<SnowTintUniforms, "origin" | "unitsPerMeter"> & { lngLat: [number, number] }) | null;
};

const uniformBlock = /* glsl */ `\
layout(std140) uniform snowTintUniforms {
  vec3 elevations;
  vec3 depths;
  vec3 color;
  vec2 origin;
  float unitsPerMeter;
  float liftM;
  float exaggeration;
  float fullCm;
  float opacity;
} snowTint;
`;

const snowTintModule = {
  name: "snowTint",
  dependencies: [project],
  vs: /* glsl */ `${uniformBlock}
out float snowElevation;
out vec2 snowGround;
`,
  fs: /* glsl */ `${uniformBlock}
in float snowElevation;
in vec2 snowGround;

float snowHash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float snowNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = snowHash(i);
  float b = snowHash(i + vec2(1.0, 0.0));
  float c = snowHash(i + vec2(0.0, 1.0));
  float d = snowHash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// Linear in elevation between base, mid, and summit, flat beyond: depthAt in @firstchair/weather.
float snowDepthAt(float e) {
  vec3 el = snowTint.elevations;
  vec3 d = snowTint.depths;
  if (e <= el.x) return d.x;
  if (e <= el.y) return mix(d.x, d.y, (e - el.x) / max(el.y - el.x, 1.0));
  if (e <= el.z) return mix(d.y, d.z, (e - el.y) / max(el.z - el.y, 1.0));
  return d.z;
}
`,
  inject: {
    "vs:DECKGL_FILTER_GL_POSITION": /* glsl */ `
    snowElevation = (geometry.worldPosition.z - snowTint.liftM) / max(snowTint.exaggeration, 0.01);
    snowGround = (geometry.worldPosition.xy - snowTint.origin) / snowTint.unitsPerMeter;
    `,
    "fs:DECKGL_FILTER_COLOR": /* glsl */ `
    float snowCover = clamp(snowDepthAt(snowElevation) / snowTint.fullCm, 0.0, 1.0);
    float snowGrain = snowNoise(snowGround / ${GRAIN_M[0].toFixed(1)}) * 0.6
      + snowNoise(snowGround / ${GRAIN_M[1].toFixed(1)}) * 0.4;
    // A dusting lands in patches; deeper snow fills them in.
    float snowAlpha = smoothstep(snowGrain * 0.5, snowGrain * 0.5 + 0.5, snowCover);
    color = vec4(snowTint.color * mix(0.9, 1.04, snowGrain), snowAlpha * snowTint.opacity);
    `,
  },
  getUniforms: (opts?: Partial<SnowTintUniforms>) =>
    opts && "elevations" in opts ? (opts as SnowTintUniforms) : {},
  uniformTypes: {
    elevations: "vec3<f32>",
    depths: "vec3<f32>",
    color: "vec3<f32>",
    origin: "vec2<f32>",
    unitsPerMeter: "f32",
    liftM: "f32",
    exaggeration: "f32",
    fullCm: "f32",
    opacity: "f32",
  },
} as const;

/**
 * Tints each fragment of a terrain mesh toward white by the modeled accumulation at its elevation, with a grain fixed
 * to the ground so it reads as snow rather than paint. Every value is a uniform, so moving the timeline only redraws.
 */
export class SnowTintExtension extends LayerExtension {
  static override extensionName = "SnowTintExtension";
  static override defaultProps = { snowTint: null };

  override getShaders() {
    return { modules: [snowTintModule] };
  }

  override draw(this: Layer<SnowTintProps>, params: { context: { viewport: Viewport } }) {
    const tint = this.props.snowTint;
    if (!tint) return;
    const { lngLat, ...rest } = tint;
    const { viewport } = params.context;
    const origin = viewport.projectFlat(lngLat) as [number, number];
    const unitsPerMeter = UNITS_PER_METER_AT_EQUATOR / Math.cos((lngLat[1] * Math.PI) / 180);
    this.setShaderModuleProps({ snowTint: { ...rest, origin, unitsPerMeter } });
  }
}

const EXTENSIONS = [new SnowTintExtension()];

/** Translucent, read-only over the terrain: it hides behind nearer slopes but never hides the runs drawn after it. */
const TINT: LayerProps["parameters"] = {
  depthCompare: "less-equal",
  depthWriteEnabled: false,
  blend: true,
  blendColorOperation: "add",
  blendColorSrcFactor: "src-alpha",
  blendColorDstFactor: "one-minus-src-alpha",
  blendAlphaOperation: "add",
  blendAlphaSrcFactor: "one",
  blendAlphaDstFactor: "one-minus-src-alpha",
};

/** Tile edges would otherwise draw skirts, which a translucent layer shows as bright seams. */
const LOAD_OPTIONS = { terrain: { workerUrl: TERRAIN_WORKER_PATH, skirtHeight: 0 } };

/** Modeled snow accumulation shaded onto the same DEM tiles MapLibre draws. */
export function snowTintLayer(
  dem: DemTileSource,
  {
    exaggeration,
    fade,
    mode,
    scene,
  }: { exaggeration: number; fade: number; mode: ViewMode; scene: SnowScene },
): TerrainLayer {
  const look = SNOW_LOOK[mode];
  const stops = shaderStops(scene.stops);
  const opacity = snowOpacity(mode, scene, fade);
  const snowTint: SnowTintProps["snowTint"] = {
    ...stops,
    color: look.color.map((c) => c / 255) as Rgb,
    lngLat: scene.origin,
    liftM: SNOW_LIFT_M,
    exaggeration: decoderExaggeration(exaggeration),
    fullCm: SNOW_FULL_CM,
    opacity,
  };
  return new TerrainLayer({
    id: SNOW_LAYER_ID,
    // Hidden rather than removed, so its tiles stay loaded for the next snowy hour.
    visible: opacity > 0 && stops.depths.some((d) => d > 0),
    elevationData: dem.tiles[0]!,
    elevationDecoder: stableDecoder(dem.encoding, exaggeration, SNOW_LIFT_M),
    tileSize: dem.tileSize,
    maxZoom: Math.min(dem.maxzoom, MAX_TILE_ZOOM),
    meshMaxError: MESH_MAX_ERROR_M,
    refinementStrategy: "no-overlap",
    color: [255, 255, 255],
    material: false,
    parameters: TINT,
    extensions: EXTENSIONS,
    loadOptions: LOAD_OPTIONS,
    pickable: false,
    ...({ snowTint } satisfies SnowTintProps),
  });
}
