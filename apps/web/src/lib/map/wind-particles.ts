import {
  COORDINATE_SYSTEM,
  Layer,
  project32,
  type DefaultProps,
  type LayerContext,
  type LayerProps,
  type UpdateParameters,
} from "@deck.gl/core";
import type { Texture } from "@luma.gl/core";
import { Geometry, Model } from "@luma.gl/engine";
import { windVector, type WindStop } from "@firstchair/weather/wind";

import { AMBER_GUST_KMH, FULL_AMBER_GUST_KMH } from "@/lib/wind/thresholds";

import type { ViewMode } from "./view-mode";

export const WIND_LAYER_ID = "wind-particles";

/** Seconds of real wind each second on screen, so a 30 km/h breeze crosses a resort in about half a minute. */
export const FLOW_TIME_SCALE = 30;
/** Seconds a particle lives before it respawns somewhere new. */
const LIFETIME_S = 4;
/** Seconds of travel behind the head that the streak draws: streaks lengthen with speed. */
const TRAIL_S = 0.55;
/** Meters above the drawn ground, enough to clear the heightmap's smoothing of ridgelines. */
export const WIND_LIFT_M = 30;
/** Streaks fade out this close to the edge of the flow box, where they wrap to the other side. */
const EDGE_FADE_M = 600;
const STREAK_WIDTH_PX = 1.6;
/** Particles per square kilometer of flow box, within the bounds below. */
const DENSITY_PER_KM2 = 70;
const MIN_PARTICLES = 1500;
const MAX_PARTICLES = 6000;

type Rgb = [number, number, number];

/** Calm and gusty colors in each look: white over satellite, ink over the painted map, cyan over the wireframe. */
export const WIND_LOOK: Record<ViewMode, { calm: Rgb; amber: Rgb; opacity: number }> = {
  tactical: { calm: [240, 248, 255], amber: [255, 176, 36], opacity: 0.85 },
  alpine: { calm: [34, 52, 84], amber: [214, 120, 0], opacity: 0.75 },
  wireframe: { calm: [150, 235, 255], amber: [255, 190, 60], opacity: 0.9 },
};

/** The rectangle particles flow through: meters east and north of its southwest corner. */
export type WindBox = { origin: [number, number]; widthM: number; heightM: number };

/** Ground elevation as drawn (exaggeration included) on a grid over the box, row by row from the south. 0 is unknown. */
export type WindHeights = { cols: number; rows: number; data: Float32Array };

/** What the particles draw at one moment. */
export type WindParticleScene = {
  box: WindBox;
  /** Wind at base, mid, and summit, lowest first. */
  stops: readonly WindStop[];
};

const METERS_PER_DEGREE = 111_320;

export function metersPerDegree(lat: number): { lng: number; lat: number } {
  return { lng: METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180), lat: METERS_PER_DEGREE };
}

/** The lng/lat of a point `x` meters east and `y` meters north of the box's corner. */
export function boxLngLat(box: WindBox, x: number, y: number): [number, number] {
  const m = metersPerDegree(box.origin[1]);
  return [box.origin[0] + x / m.lng, box.origin[1] + y / m.lat];
}

const BOX_PAD_M = 1500;
const MIN_BOX_M = 6000;
const MAX_BOX_M = 16000;

/**
 * A flow box over everything in `positions` (lifts, runs, weather points), padded, at least 6 km and at most 16 km on
 * a side, centered on their middle. Without positions, a 6 km square around `center`.
 */
export function windBox(center: [number, number], positions: Iterable<readonly number[]>): WindBox {
  let [w, s, e, n] = [center[0], center[1], center[0], center[1]];
  for (const p of positions) {
    const [lng, lat] = p;
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
    w = Math.min(w, lng!);
    e = Math.max(e, lng!);
    s = Math.min(s, lat!);
    n = Math.max(n, lat!);
  }
  const midLat = (s + n) / 2;
  const m = metersPerDegree(midLat);
  const size = (span: number) => Math.min(MAX_BOX_M, Math.max(MIN_BOX_M, span + 2 * BOX_PAD_M));
  const widthM = size((e - w) * m.lng);
  const heightM = size((n - s) * m.lat);
  const midLng = (w + e) / 2;
  return {
    origin: [midLng - widthM / 2 / m.lng, midLat - heightM / 2 / m.lat],
    widthM,
    heightM,
  };
}

/** How many particles a box gets. */
export function particleCount(box: WindBox): number {
  const km2 = (box.widthM * box.heightM) / 1e6;
  return Math.round(Math.min(MAX_PARTICLES, Math.max(MIN_PARTICLES, km2 * DENSITY_PER_KM2)));
}

/** Cells on a side of the heightmap: about one every 80 m, within bounds that keep sampling quick. */
export function heightGrid(box: WindBox): { cols: number; rows: number } {
  const cells = (m: number) => Math.min(128, Math.max(32, Math.round(m / 80) + 1));
  return { cols: cells(box.widthM), rows: cells(box.heightM) };
}

/** Samples the drawn terrain on the box's grid. Unknown elevations (null or 0) are stored as 0. */
export function sampleHeights(
  box: WindBox,
  sample: (lng: number, lat: number) => number | null,
): WindHeights {
  const { cols, rows } = heightGrid(box);
  const data = new Float32Array(cols * rows);
  for (let j = 0; j < rows; j++) {
    const y = (j / (rows - 1)) * box.heightM;
    for (let i = 0; i < cols; i++) {
      const [lng, lat] = boxLngLat(box, (i / (cols - 1)) * box.widthM, y);
      const z = sample(lng, lat);
      data[j * cols + i] = z !== null && Number.isFinite(z) ? z : 0;
    }
  }
  return { cols, rows, data };
}

type Vec3 = [number, number, number];

/**
 * Exactly three stops for the shader, lowest first: true elevation, velocity on screen east and north in meters a
 * second, and gusts. Missing stops repeat the nearest; none means still air.
 */
export function shaderWind(stops: readonly WindStop[]): {
  elevations: Vec3;
  east: Vec3;
  north: Vec3;
  gusts: Vec3;
} {
  const sorted = [...stops].sort((a, b) => a.elevationM - b.elevationM);
  if (sorted.length === 0) {
    return { elevations: [0, 1, 2], east: [0, 0, 0], north: [0, 0, 0], gusts: [0, 0, 0] };
  }
  const pick = (i: number) => sorted[Math.min(sorted.length - 1, i)]!;
  const three = sorted.length >= 3 ? [sorted[0]!, sorted[1]!, sorted.at(-1)!] : [0, 1, 2].map(pick);
  const velocity = three.map((s) => windVector((s.speedKmh / 3.6) * FLOW_TIME_SCALE, s.fromDeg));
  return {
    elevations: three.map((s) => s.elevationM) as Vec3,
    east: velocity.map((v) => v.east) as Vec3,
    north: velocity.map((v) => v.north) as Vec3,
    gusts: three.map((s) => s.gustKmh) as Vec3,
  };
}

type WindUniforms = {
  elevations: Vec3;
  east: Vec3;
  north: Vec3;
  gusts: Vec3;
  calmColor: Vec3;
  amberColor: Vec3;
  size: [number, number];
  grid: [number, number];
  time: number;
  lifetime: number;
  trail: number;
  exaggeration: number;
  liftM: number;
  opacity: number;
  widthPx: number;
  amberFrom: number;
  amberTo: number;
  edgeM: number;
};

const uniformBlock = /* glsl */ `\
layout(std140) uniform windUniforms {
  vec3 elevations;
  vec3 east;
  vec3 north;
  vec3 gusts;
  vec3 calmColor;
  vec3 amberColor;
  vec2 size;
  vec2 grid;
  float time;
  float lifetime;
  float trail;
  float exaggeration;
  float liftM;
  float opacity;
  float widthPx;
  float amberFrom;
  float amberTo;
  float edgeM;
} wind;
`;

const windModule = {
  name: "wind",
  vs: uniformBlock,
  fs: uniformBlock,
  uniformTypes: {
    elevations: "vec3<f32>",
    east: "vec3<f32>",
    north: "vec3<f32>",
    gusts: "vec3<f32>",
    calmColor: "vec3<f32>",
    amberColor: "vec3<f32>",
    size: "vec2<f32>",
    grid: "vec2<f32>",
    time: "f32",
    lifetime: "f32",
    trail: "f32",
    exaggeration: "f32",
    liftM: "f32",
    opacity: "f32",
    widthPx: "f32",
    amberFrom: "f32",
    amberTo: "f32",
    edgeM: "f32",
  },
} as const;

const vs = /* glsl */ `\
#version 300 es
#define SHADER_NAME wind-particle-layer-vertex-shader
in vec2 positions;
in vec3 instanceSeeds;
uniform sampler2D windHeights;
out vec3 vColor;
out float vAlpha;
out float vSide;

float windHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float windTexel(ivec2 i) {
  return texelFetch(windHeights, clamp(i, ivec2(0), ivec2(wind.grid) - 1), 0).r;
}

// Drawn ground elevation at a point in the box, bilinear between grid cells; 0 where any corner is unknown.
float windGround(vec2 m) {
  vec2 g = clamp(m / wind.size, 0.0, 1.0) * (wind.grid - 1.0);
  ivec2 i = ivec2(floor(g));
  vec2 f = fract(g);
  float a = windTexel(i);
  float b = windTexel(i + ivec2(1, 0));
  float c = windTexel(i + ivec2(0, 1));
  float d = windTexel(i + ivec2(1, 1));
  if (a == 0.0 || b == 0.0 || c == 0.0 || d == 0.0) return 0.0;
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// Linear in elevation between base, mid, and summit, flat beyond, like the snow tint.
float windStop(vec3 v, float e) {
  vec3 el = wind.elevations;
  if (e <= el.x) return v.x;
  if (e <= el.y) return mix(v.x, v.y, (e - el.x) / max(el.y - el.x, 1.0));
  if (e <= el.z) return mix(v.y, v.z, (e - el.y) / max(el.z - el.y, 1.0));
  return v.z;
}

void main(void) {
  float clock = instanceSeeds.z + wind.time / wind.lifetime;
  float cycle = floor(clock);
  float life = fract(clock);
  vec2 spawn = vec2(
    windHash(instanceSeeds.xy * 113.0 + cycle * 7.13),
    windHash(instanceSeeds.yx * 71.0 + cycle * 3.71)
  ) * wind.size;

  float spawnGround = windGround(spawn);
  float elevation = spawnGround / max(wind.exaggeration, 0.01);
  vec2 velocity = vec2(windStop(wind.east, elevation), windStop(wind.north, elevation));
  float age = life * wind.lifetime;
  vec2 head = spawn + velocity * age;
  vec2 tail = spawn + velocity * max(age - wind.trail, 0.0);
  // Wrap the streak as a whole, by where its head is, so it never stretches across the box.
  vec2 shift = floor(head / wind.size) * wind.size;
  head -= shift;
  tail -= shift;

  float headGround = windGround(head);
  float tailGround = windGround(tail);
  vec4 headClip = project_position_to_clipspace(vec3(head, headGround + wind.liftM), vec3(0.0), vec3(0.0));
  vec4 tailClip = project_position_to_clipspace(vec3(tail, tailGround + wind.liftM), vec3(0.0), vec3(0.0));
  vec4 p = mix(tailClip, headClip, positions.x);

  vec2 screen = (headClip.xy / headClip.w - tailClip.xy / tailClip.w) * project.viewportSize;
  vec2 dir = length(screen) > 0.001 ? normalize(screen) : vec2(1.0, 0.0);
  vec2 offset = vec2(dir.y, -dir.x) * positions.y * wind.widthPx * 0.5;
  gl_Position = p + vec4(project_pixel_size_to_clipspace(offset), 0.0, 0.0);

  float edge = min(min(head.x, wind.size.x - head.x), min(head.y, wind.size.y - head.y));
  float known = step(0.5, min(min(spawnGround, headGround), tailGround));
  float gust = windStop(wind.gusts, elevation);
  vColor = mix(wind.calmColor, wind.amberColor, smoothstep(wind.amberFrom, wind.amberTo, gust));
  vAlpha = wind.opacity * known * sin(3.14159265 * life) * smoothstep(0.0, wind.edgeM, edge)
    * mix(0.05, 1.0, positions.x);
  vSide = positions.y;
}
`;

const fs = /* glsl */ `\
#version 300 es
#define SHADER_NAME wind-particle-layer-fragment-shader
precision highp float;
in vec3 vColor;
in float vAlpha;
in float vSide;
out vec4 fragColor;

void main(void) {
  float a = vAlpha * (1.0 - smoothstep(0.4, 1.0, abs(vSide)));
  if (a < 0.004) discard;
  fragColor = vec4(vColor, a);
}
`;

export type WindParticleLayerProps = {
  box: WindBox;
  heights: WindHeights;
  stops: readonly WindStop[];
  mode: ViewMode;
  /** The terrain exaggeration the heights were sampled at. */
  exaggeration: number;
  /** Fades the particles with the overlay. */
  fade: number;
  /** Seconds since the flow started, read at draw time so animating needs no new layer. */
  clock: () => number;
};

const defaultProps: DefaultProps<WindParticleLayerProps> = {
  box: { type: "object", value: { origin: [0, 0], widthM: 1, heightM: 1 }, compare: true },
  heights: { type: "object", value: { cols: 2, rows: 2, data: new Float32Array(4) } },
  stops: { type: "array", value: [] },
  mode: "tactical",
  exaggeration: 1,
  fade: 1,
  clock: { type: "function", value: () => 0 },
};

/** A mulberry32 stream, so the same box always seeds the same particles. */
function seededRandom(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type State = { model?: Model; heightTexture?: Texture; heights?: WindHeights };

/**
 * Wind streaks drifting over the terrain. Every particle's path is a function of its seed and the clock, worked out in
 * the vertex shader, and its height comes from a heightmap of MapLibre's terrain, so a frame costs one instanced draw
 * and a uniform update. The streaks depth-test against the terrain and hide behind ridges.
 */
export class WindParticleLayer extends Layer<WindParticleLayerProps & LayerProps> {
  static override layerName = "WindParticleLayer";
  static override defaultProps = defaultProps;
  declare state: State;

  override getShaders() {
    return super.getShaders({ vs, fs, modules: [project32, windModule] });
  }

  override initializeState() {
    this.getAttributeManager()!.addInstanced({
      instanceSeeds: {
        size: 3,
        update: (
          attribute: { value: { [index: number]: number } | null },
          { numInstances }: { numInstances: number },
        ) => {
          const value = attribute.value;
          if (!value) return;
          const random = seededRandom(numInstances);
          for (let i = 0; i < numInstances * 3; i++) value[i] = random();
        },
      },
    });
  }

  override updateState(params: UpdateParameters<this>) {
    super.updateState(params);
    if (!this.state.model) {
      this.state.model = this.getModel();
      this.getAttributeManager()!.invalidateAll();
    }
    if (this.props.heights !== this.state.heights) this.uploadHeights();
  }

  override finalizeState(context: LayerContext) {
    this.state.heightTexture?.destroy();
    this.state.model?.destroy();
    super.finalizeState(context);
  }

  override draw() {
    const { model, heightTexture } = this.state;
    if (!model || !heightTexture) return;
    const { box, heights, stops, mode, exaggeration, fade, clock } = this.props;
    const look = WIND_LOOK[mode];
    const uniforms: WindUniforms = {
      ...shaderWind(stops),
      calmColor: look.calm.map((c) => c / 255) as Vec3,
      amberColor: look.amber.map((c) => c / 255) as Vec3,
      size: [box.widthM, box.heightM],
      grid: [heights.cols, heights.rows],
      time: clock(),
      lifetime: LIFETIME_S,
      trail: TRAIL_S,
      exaggeration,
      liftM: WIND_LIFT_M,
      opacity: look.opacity * fade,
      widthPx: STREAK_WIDTH_PX,
      amberFrom: AMBER_GUST_KMH,
      amberTo: FULL_AMBER_GUST_KMH,
      edgeM: EDGE_FADE_M,
    };
    model.shaderInputs.setProps({ wind: { ...uniforms, windHeights: heightTexture } });
    model.draw(this.context.renderPass);
  }

  private uploadHeights() {
    const { heights } = this.props;
    const old = this.state.heightTexture;
    const sameSize = old && old.width === heights.cols && old.height === heights.rows;
    const texture = sameSize
      ? old
      : this.context.device.createTexture({
          format: "r32float",
          width: heights.cols,
          height: heights.rows,
          mipLevels: 1,
          sampler: {
            minFilter: "nearest",
            magFilter: "nearest",
            addressModeU: "clamp-to-edge",
            addressModeV: "clamp-to-edge",
          },
        });
    texture.writeData(heights.data);
    if (!sameSize) old?.destroy();
    this.setState({ heightTexture: texture, heights });
  }

  private getModel(): Model {
    // Two triangles per streak: x runs tail to head, y across it.
    const positions = new Float32Array([0, -1, 0, 1, 1, -1, 1, 1]);
    return new Model(this.context.device, {
      ...this.getShaders(),
      id: this.props.id,
      bufferLayout: this.getAttributeManager()!.getBufferLayouts(),
      geometry: new Geometry({
        topology: "triangle-strip",
        attributes: { positions: { size: 2, value: positions } },
      }),
      isInstanced: true,
    });
  }
}

/** Streaks render over the terrain, test against its depth, and never write their own. */
const PARTICLE_PARAMETERS: LayerProps["parameters"] = {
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

export function windParticleLayer(props: WindParticleLayerProps) {
  return new WindParticleLayer({
    id: WIND_LAYER_ID,
    ...props,
    numInstances: particleCount(props.box),
    coordinateSystem: COORDINATE_SYSTEM.METER_OFFSETS,
    coordinateOrigin: [props.box.origin[0], props.box.origin[1], 0],
    pickable: false,
    parameters: PARTICLE_PARAMETERS,
  });
}
