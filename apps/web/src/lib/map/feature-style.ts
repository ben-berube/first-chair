import type { LiftStatusValue, TrailStatusValue } from "@firstchair/adapters";

import type { Difficulty, LiftKind } from "./resort-features";
import type { ViewMode } from "./view-mode";

export type Rgba = [number, number, number, number];

export const RUN_COLOR: Record<Difficulty, Rgba> = {
  green: [34, 197, 94, 255],
  blue: [59, 130, 246, 255],
  red: [239, 68, 68, 255],
  black: [15, 18, 26, 255],
  "double-black": [15, 18, 26, 255],
  park: [249, 115, 22, 255],
  unknown: [156, 163, 175, 255],
};

const DARK_HALO: Rgba = [8, 10, 15, 115];
const LIGHT_HALO: Rgba = [255, 255, 255, 105];

/** A dark run disappears into trees and a light one into snow, so each gets the opposite halo. */
export function runHalo(difficulty: Difficulty): Rgba {
  return difficulty === "black" || difficulty === "double-black" ? LIGHT_HALO : DARK_HALO;
}

export const LIFT_COLOR: Rgba = [190, 246, 255, 255];
export const LIFT_CASING: Rgba = [8, 10, 15, 170];
export const STATION_FILL: Rgba = [236, 254, 255, 255];
export const SELECTION_COLOR: Rgba = [38, 181, 206, 255];
export const HOVER_COLOR: Rgba = [255, 255, 255, 110];
/** Running is a bright green-cyan, distinct from the selection cyan; closed is red at reduced opacity. */
export const LIFT_STATUS_COLOR: LiftStatusColors = {
  open: [40, 236, 176, 255],
  closed: [239, 68, 68, 150],
  hold: [251, 176, 36, 255],
};

/** Pixels. Gondolas and trams read heavier than chairs; surface lifts are thin and dashed. */
export const LIFT_WIDTH: Record<LiftKind, number> = {
  tram: 5,
  gondola: 4.5,
  chair: 2.5,
  surface: 2,
  other: 2.5,
};

const SOLID: [number, number] = [0, 0];
const SCHEDULED_DASH: [number, number] = [1.5, 2];
/** Surface lifts are dashed; a scheduled lift of any kind gets a finer dash, so it reads as not running yet. */
export const liftDash = (kind: LiftKind, status?: LiftStatusValue): [number, number] =>
  status === "scheduled" ? SCHEDULED_DASH : kind === "surface" ? [3, 2] : SOLID;

/** Lift colors for live status. Scheduled and unknown derive from the palette's plain lift color. */
export type LiftStatusColors = { open: Rgba; closed: Rgba; hold: Rgba };

/** How runs, lifts, and labels are colored in one view mode. Selection stays cyan everywhere. */
export type FeaturePalette = {
  run: Record<Difficulty, Rgba>;
  runHalo: (difficulty: Difficulty) => Rgba;
  /** Halo width on the ground, clamped in pixels. */
  halo: { meters: number; minPixels: number; maxPixels: number };
  /** Halos add light to what's under them instead of covering it, so lines glow. */
  glow: boolean;
  doubleBlackStripe: Rgba;
  lift: Rgba;
  liftCasing: Rgba;
  stationFill: Rgba;
  stationLine: Rgba;
  label: { run: Rgba; lift: Rgba; outline: Rgba };
  liftStatus: LiftStatusColors;
  /** The corduroy stripe down a groomed run. */
  groomed: Rgba;
};

const withAlpha = ([r, g, b]: Rgba, a: number): Rgba => [r, g, b, a];

/** Closed runs keep this share of their color's saturation. */
export const CLOSED_RUN_SATURATION = 0.3;
const CLOSED_RUN_ALPHA = 0.55;
const DIMMED_ALPHA = 0.45;

/** Pulls a color toward its own luminance gray, keeping `saturation` (0 to 1) of the difference. */
export function desaturate([r, g, b, a]: Rgba, saturation: number): Rgba {
  const gray = 0.299 * r + 0.587 * g + 0.114 * b;
  const mix = (c: number) => Math.round(gray + (c - gray) * saturation);
  return [mix(r), mix(g), mix(b), a];
}

const dim = (c: Rgba, factor: number): Rgba => withAlpha(c, Math.round(c[3] * factor));

/** Open runs keep their difficulty color; closed ones fade to gray. */
export function runColor(
  p: FeaturePalette,
  difficulty: Difficulty,
  status?: TrailStatusValue,
): Rgba {
  const color = p.run[difficulty];
  return status === "closed"
    ? dim(desaturate(color, CLOSED_RUN_SATURATION), CLOSED_RUN_ALPHA)
    : color;
}

export function runHaloColor(
  p: FeaturePalette,
  difficulty: Difficulty,
  status?: TrailStatusValue,
): Rgba {
  const halo = p.runHalo(difficulty);
  return status === "closed" ? dim(halo, DIMMED_ALPHA) : halo;
}

/** A lift with no live status (no feed, unmatched, or `unknown`) keeps the palette's plain lift color. */
export function liftColor(p: FeaturePalette, status?: LiftStatusValue): Rgba {
  switch (status) {
    case "open":
    case "closed":
    case "hold":
      return p.liftStatus[status];
    case "scheduled":
      return dim(p.lift, DIMMED_ALPHA);
    case "unknown":
    case undefined:
      return p.lift;
    default: {
      const unreachable: never = status;
      return unreachable;
    }
  }
}

export function liftCasingColor(p: FeaturePalette, status?: LiftStatusValue): Rgba {
  return status === "closed" || status === "scheduled"
    ? dim(p.liftCasing, DIMMED_ALPHA)
    : p.liftCasing;
}

/** Emissive neon over the void: emerald, electric cobalt, and violet-to-white for the black diamonds. */
const NEON_RUN: Record<Difficulty, Rgba> = {
  green: [60, 240, 140, 255],
  blue: [70, 145, 255, 255],
  red: [255, 86, 100, 255],
  black: [190, 160, 255, 255],
  "double-black": [240, 232, 255, 255],
  park: [255, 160, 70, 255],
  unknown: [175, 185, 205, 255],
};

/** Gouache trail-map inks on white snow. */
const PAINTED_RUN: Record<Difficulty, Rgba> = {
  green: [30, 150, 72, 255],
  blue: [28, 92, 205, 255],
  red: [205, 38, 45, 255],
  black: [18, 20, 26, 255],
  "double-black": [18, 20, 26, 255],
  park: [228, 108, 20, 255],
  unknown: [110, 115, 125, 255],
};

const SNOW_HALO: Rgba = [255, 253, 247, 170];
const INK: Rgba = [24, 30, 42, 255];

export const FEATURE_PALETTE: Record<ViewMode, FeaturePalette> = {
  tactical: {
    run: RUN_COLOR,
    runHalo,
    halo: { meters: 24, minPixels: 4, maxPixels: 12 },
    glow: false,
    doubleBlackStripe: [255, 255, 255, 200],
    lift: LIFT_COLOR,
    liftCasing: LIFT_CASING,
    stationFill: STATION_FILL,
    stationLine: LIFT_CASING,
    label: { run: [255, 255, 255, 235], lift: LIFT_COLOR, outline: [8, 10, 15, 230] },
    liftStatus: LIFT_STATUS_COLOR,
    groomed: [255, 255, 255, 150],
  },
  wireframe: {
    run: NEON_RUN,
    runHalo: (d) => withAlpha(NEON_RUN[d], 80),
    halo: { meters: 40, minPixels: 8, maxPixels: 22 },
    glow: true,
    doubleBlackStripe: [120, 90, 220, 220],
    lift: [225, 240, 255, 255],
    liftCasing: [150, 190, 255, 70],
    stationFill: [240, 248, 255, 255],
    stationLine: [150, 190, 255, 160],
    label: { run: [235, 240, 255, 240], lift: [225, 240, 255, 255], outline: [8, 10, 15, 230] },
    liftStatus: {
      open: [70, 255, 200, 255],
      closed: [255, 80, 96, 150],
      hold: [255, 196, 60, 255],
    },
    groomed: [240, 248, 255, 140],
  },
  alpine: {
    run: PAINTED_RUN,
    runHalo: () => SNOW_HALO,
    halo: { meters: 24, minPixels: 4, maxPixels: 12 },
    glow: false,
    doubleBlackStripe: [255, 255, 255, 200],
    lift: [34, 36, 44, 255],
    liftCasing: SNOW_HALO,
    stationFill: [255, 253, 247, 255],
    stationLine: INK,
    label: { run: INK, lift: INK, outline: [255, 253, 247, 235] },
    liftStatus: { open: [0, 150, 112, 255], closed: [196, 36, 40, 150], hold: [214, 132, 0, 255] },
    groomed: [255, 253, 247, 190],
  },
};
