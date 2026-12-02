import type { Position } from "@firstchair/geo";

import type { ResortFeatures } from "./resort-features";

type TrailGeometry =
  { type: "LineString"; coordinates: Position[] } | { type: "Polygon"; coordinates: Position[][] };

export type TrailCollection = {
  type: "FeatureCollection";
  features: { type: "Feature"; properties: { id: string }; geometry: TrailGeometry }[];
};

/**
 * Every run as the clearing it cuts through the forest: area runs as filled polygons, the rest as lines. Area runs
 * are the ones without a length.
 */
export function trailClearings(features: ResortFeatures | null): TrailCollection {
  const out: TrailCollection = { type: "FeatureCollection", features: [] };
  for (const run of features?.runs ?? []) {
    for (const line of run.lines) {
      const geometry: TrailGeometry =
        run.lengthM === null && line.length >= 4
          ? { type: "Polygon", coordinates: [line] }
          : { type: "LineString", coordinates: line };
      out.features.push({ type: "Feature", properties: { id: run.id }, geometry });
    }
  }
  return out;
}

export type PatternImage = { width: number; height: number; data: Uint8ClampedArray };

type Rgb = readonly [number, number, number];

/** Sunlit and shaded flanks of a painted spruce, and the cobalt shadow it throws on the snow. */
const TREE_LIT: Rgb = [46, 84, 66];
const TREE_SHADE: Rgb = [20, 40, 31];
const TREE_SHADOW: Rgb = [70, 98, 146];

/** Deterministic, so the forest looks the same on every load. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Source-over blend of one color into a pixel, wrapping at the edges so the pattern tiles seamlessly. */
function blend(img: PatternImage, x: number, y: number, rgb: Rgb, alpha: number) {
  if (alpha <= 0) return;
  const px = ((Math.round(x) % img.width) + img.width) % img.width;
  const py = ((Math.round(y) % img.height) + img.height) % img.height;
  const i = (py * img.width + px) * 4;
  const d = img.data;
  const da = d[i + 3]! / 255;
  const a = alpha + da * (1 - alpha);
  for (let c = 0; c < 3; c++) {
    d[i + c] = Math.round((rgb[c]! * alpha + d[i + c]! * da * (1 - alpha)) / a);
  }
  d[i + 3] = Math.round(a * 255);
}

/** A conifer: a narrow triangle, lit on its left flank, with an elliptical shadow down and to the right. */
function drawTree(img: PatternImage, cx: number, baseY: number, h: number) {
  const halfBase = h * 0.3;
  const shadowW = h * 0.45;
  const shadowH = h * 0.16;
  for (let y = -shadowH; y <= shadowH; y++) {
    for (let x = -shadowW; x <= shadowW; x++) {
      const r = (x / shadowW) ** 2 + (y / shadowH) ** 2;
      if (r <= 1) blend(img, cx + h * 0.28 + x, baseY + y, TREE_SHADOW, 0.32 * (1 - r));
    }
  }
  for (let dy = 0; dy <= h; dy++) {
    const half = (halfBase * dy) / h;
    for (let dx = -Math.ceil(half); dx <= Math.ceil(half); dx++) {
      const edge = Math.min(1, half + 0.5 - Math.abs(dx));
      if (edge <= 0) continue;
      blend(img, cx + dx, baseY - h + dy, dx < 0 ? TREE_LIT : TREE_SHADE, edge);
    }
  }
}

/**
 * A tile of painted evergreens on transparent snow for the forest's `fill-pattern`: trees jittered on a grid, drawn
 * back to front so lower ones overlap, at `scale` pixels per CSS pixel.
 */
export function treePattern({
  size = 96,
  spacing = 9,
  scale = 1,
  seed = 7,
}: { size?: number; spacing?: number; scale?: number; seed?: number } = {}): PatternImage {
  const px = Math.round(size * scale);
  const img: PatternImage = { width: px, height: px, data: new Uint8ClampedArray(px * px * 4) };
  const rand = mulberry32(seed);
  const cells = Math.floor(size / spacing);
  const trees: { x: number; y: number; h: number }[] = [];
  for (let row = 0; row < cells; row++) {
    for (let col = 0; col < cells; col++) {
      if (rand() < 0.12) continue;
      trees.push({
        x: (col + 0.15 + rand() * 0.7) * spacing,
        y: (row + 0.15 + rand() * 0.7) * spacing,
        h: spacing * (0.75 + rand() * 0.55),
      });
    }
  }
  trees.sort((a, b) => a.y - b.y);
  for (const t of trees) drawTree(img, t.x * scale, t.y * scale, t.h * scale);
  return img;
}
