import type { Difficulty, LiftKind } from "./resort-features";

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
