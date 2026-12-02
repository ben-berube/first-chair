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

/** Pixels. Gondolas and trams read heavier than chairs; surface lifts are thin and dashed. */
export const LIFT_WIDTH: Record<LiftKind, number> = {
  tram: 5,
  gondola: 4.5,
  chair: 2.5,
  surface: 2,
  other: 2.5,
};

const SOLID: [number, number] = [0, 0];
export const liftDash = (kind: LiftKind): [number, number] => (kind === "surface" ? [3, 2] : SOLID);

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
};

const withAlpha = ([r, g, b]: Rgba, a: number): Rgba => [r, g, b, a];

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
  },
};
