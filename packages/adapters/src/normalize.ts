import type { LiftStatusValue, TrailDifficulty, TrailStatusValue } from "./schema.ts";

const ONES = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

/** Spells out a non-negative integer below one million, for example 42 -> "forty two". */
export function numberToWords(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n >= 1_000_000) return String(n);
  if (n < 20) return ONES[n]!;
  if (n < 100) {
    const rest = n % 10;
    return rest ? `${TENS[Math.floor(n / 10)]} ${ONES[rest]}` : TENS[n / 10]!;
  }
  if (n < 1000) {
    const rest = n % 100;
    const head = `${ONES[Math.floor(n / 100)]} hundred`;
    return rest ? `${head} ${numberToWords(rest)}` : head;
  }
  const rest = n % 1000;
  const head = `${numberToWords(Math.floor(n / 1000))} thousand`;
  return rest ? `${head} ${numberToWords(rest)}` : head;
}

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

const STRIPPED = new Set([
  "lift",
  "lifts",
  "chairlift",
  "chairlifts",
  "chair",
  "chairs",
  "express",
  "quad",
]);

/**
 * Canonical form of a lift or trail name for matching resort feeds against OpenStreetMap:
 * lowercase, accents and punctuation dropped, "lift", "express", "chair", and "quad" removed,
 * numerals spelled out, whitespace collapsed. "American Eagle Express Lift" and "american eagle"
 * both become "american eagle"; "Lift 6" becomes "six". A name made only of stripped words keeps
 * them, so "Express Lift" stays "express lift" rather than vanishing.
 */
export function normalizeName(name: string): string {
  const words = name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/(\d)([a-z])/g, "$1 $2")
    .replace(/([a-z])(\d)/g, "$1 $2")
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((word) => (/^\d+$/.test(word) ? numberToWords(Number(word)) : word));
  const kept = words.filter((word) => !STRIPPED.has(word));
  return (kept.length ? kept : words).join(" ");
}
