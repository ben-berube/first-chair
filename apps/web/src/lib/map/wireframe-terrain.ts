import type { LayerProps } from "@deck.gl/core";
import { TerrainLayer } from "@deck.gl/geo-layers";

import { DepthFadeExtension } from "./depth-fade";
import type { DemTileSource } from "./providers";

/** loaders.gl's terrain worker, served from the app instead of its default unpkg.com URL. */
export const TERRAIN_WORKER_PATH = "/loaders-terrain-worker.js";

export const WIREFRAME_LAYER_ID = "wireframe-terrain";

/** Periwinkle slate: warmer than the HUD's cyan, which stays reserved for focus and the Jarvis route. */
export const WIREFRAME_MESH: [number, number, number, number] = [150, 158, 210, 255];
export const WIREFRAME_OPACITY = 0.3;

/** Martini error tolerance in meters: coarse enough that the mesh reads as lines, not a solid sheet. */
const MESH_MAX_ERROR_M = 12;
/** Finer DEM tiles only add lines too dense to read, and four times the tiles to mesh. */
const MAX_TILE_ZOOM = 12;
/**
 * Meters the mesh rides above the ground. Its triangles are coarser than MapLibre's surface, so in concave valleys
 * they would otherwise pass under the terrain and be hidden by it.
 */
export const WIREFRAME_LIFT_M = 20;

export type ElevationDecoder = {
  rScaler: number;
  gScaler: number;
  bScaler: number;
  offset: number;
};

/**
 * Meters from a DEM pixel, scaled by the terrain exaggeration so the mesh sits on MapLibre's surface, then raised
 * `liftM` (not exaggerated).
 */
export function elevationDecoder(
  encoding: DemTileSource["encoding"],
  exaggeration: number,
  liftM = 0,
): ElevationDecoder {
  const x = exaggeration;
  switch (encoding) {
    case "terrarium":
      return { rScaler: 256 * x, gScaler: x, bScaler: x / 256, offset: -32768 * x + liftM };
    case "mapbox":
      return {
        rScaler: 6553.6 * x,
        gScaler: 25.6 * x,
        bScaler: 0.1 * x,
        offset: -10000 * x + liftM,
      };
    default: {
      const unreachable: never = encoding;
      throw new Error(`unknown DEM encoding ${String(unreachable)}`);
    }
  }
}

const decoders = new Map<string, ElevationDecoder>();

/** The exaggeration a decoder is built for, rounded so small changes reuse the same decoder. */
export const decoderExaggeration = (exaggeration: number) => Math.round(exaggeration * 100) / 100;

/** The same object for the same inputs: a new decoder makes the TerrainLayer refetch every tile. */
export function stableDecoder(
  encoding: DemTileSource["encoding"],
  exaggeration: number,
  liftM: number,
) {
  const x = decoderExaggeration(exaggeration);
  const key = `${encoding}:${x}:${liftM}`;
  let decoder = decoders.get(key);
  if (!decoder) {
    decoder = elevationDecoder(encoding, x, liftM);
    decoders.set(key, decoder);
  }
  return decoder;
}

const EXTENSIONS = [new DepthFadeExtension()];

/**
 * Additive and hidden behind nearer terrain, but writing no depth, so overlapping lines brighten instead of cutting
 * each other off. Drawn through the terrain, the back slopes read as a second mesh floating above the front ones.
 */
const LINES: LayerProps["parameters"] = {
  depthCompare: "less-equal",
  depthWriteEnabled: false,
  blend: true,
  blendColorOperation: "add",
  blendColorSrcFactor: "src-alpha",
  blendColorDstFactor: "one",
  blendAlphaOperation: "add",
  blendAlphaSrcFactor: "one",
  blendAlphaDstFactor: "one-minus-src-alpha",
};

/** Tile edges would otherwise draw skirts: vertical walls of lines along every seam. */
const LOAD_OPTIONS = { terrain: { workerUrl: TERRAIN_WORKER_PATH, skirtHeight: 0 } };

/** A translucent, depth-faded wireframe of the terrain from the same DEM tiles MapLibre draws. */
export function wireframeTerrainLayer(
  dem: DemTileSource,
  { exaggeration, opacity }: { exaggeration: number; opacity: number },
): TerrainLayer {
  return new TerrainLayer({
    id: WIREFRAME_LAYER_ID,
    elevationData: dem.tiles[0]!,
    elevationDecoder: stableDecoder(dem.encoding, exaggeration, WIREFRAME_LIFT_M),
    tileSize: dem.tileSize,
    maxZoom: Math.min(dem.maxzoom, MAX_TILE_ZOOM),
    meshMaxError: MESH_MAX_ERROR_M,
    refinementStrategy: "no-overlap",
    wireframe: true,
    color: WIREFRAME_MESH,
    material: false,
    opacity: WIREFRAME_OPACITY * opacity,
    parameters: LINES,
    extensions: EXTENSIONS,
    loadOptions: LOAD_OPTIONS,
    pickable: false,
  });
}
