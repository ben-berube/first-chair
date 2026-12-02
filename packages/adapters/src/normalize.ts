import type { LiftStatusValue, TrailDifficulty, TrailStatusValue } from "./schema.ts";

/** Inches to centimeters, to one decimal place. Every snow field in the contract is centimeters. */
export function inchesToCm(inches: number): number {
  return Math.round(inches * 25.4) / 10;
}

const has = (text: string, patterns: readonly RegExp[]) => patterns.some((p) => p.test(text));

/** Maps a feed's lift status word ("Open", "Wind Hold", "Expected 10am") onto the contract. */
export function toLiftStatus(text: string | null | undefined): LiftStatusValue {
  const t = (text ?? "").toLowerCase();
  if (has(t, [/hold/, /delay/, /\bwind\b/, /mechanical/, /paused/])) return "hold";
  if (has(t, [/schedul/, /expected/, /anticipated/, /opening/, /\bopens\b/])) return "scheduled";
  if (has(t, [/clos/, /not (open|running|operating)/, /\boff\b/, /\bstopped\b/])) return "closed";
  if (has(t, [/open/, /running/, /operating/, /spinning/])) return "open";
  return "unknown";
}

export function toTrailStatus(text: string | null | undefined): TrailStatusValue {
  const t = (text ?? "").toLowerCase();
  if (/groom/.test(t)) return "groomed";
  if (/clos/.test(t)) return "closed";
  if (/open/.test(t)) return "open";
  return "unknown";
}

/** Maps "Beginner", "More Difficult", "Double Black Diamond", "Terrain Park", and friends. */
export function toDifficulty(text: string | null | undefined): TrailDifficulty | undefined {
  const t = (text ?? "").toLowerCase();
  if (has(t, [/double/, /expert/, /extreme/])) return "double-black";
  if (has(t, [/park/, /freestyle/])) return "terrain-park";
  if (has(t, [/black/, /advanced/, /most difficult/])) return "black";
  if (has(t, [/blue/, /intermediate/, /more difficult/])) return "blue";
  if (has(t, [/green/, /beginner/, /easiest/, /\beasy\b/])) return "green";
  return undefined;
}
