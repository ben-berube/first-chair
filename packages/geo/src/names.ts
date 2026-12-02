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

/** Words that say what kind of lift something is rather than which one. */
const STRIPPED = new Set([
  "lift",
  "lifts",
  "chairlift",
  "chairlifts",
  "chair",
  "chairs",
  "express",
  "double",
  "triple",
  "quad",
  "carpet",
  "conveyor",
  "surface",
  "tow",
  "poma",
  "the",
]);

/** Spellings feeds and OpenStreetMap disagree on, mapped to one form. */
const ALIASES: Record<string, string> = {
  hi: "high",
  mt: "mount",
  st: "saint",
  bros: "brothers",
  ez: "easy",
  ii: "two",
  iii: "three",
};

/** Feeds mark trail sections as "Oh No (U)" and "Oh No (L)". */
const SECTIONS: Record<string, string> = { u: "upper", m: "middle", l: "lower" };

/**
 * Canonical words of a lift or trail name, for matching resort feeds against OpenStreetMap:
 * lowercase, accents and apostrophes dropped, other punctuation splits words, numerals and
 * ordinals spelled out ("Lift 6" and "6th" are "six"), "(U)" and "(L)" read as upper and lower,
 * "Lift Line" as "Liftline", and words for the kind of lift ("lift", "express", "chair", "quad",
 * "carpet", "high speed") and "the" removed. A name made only of removed words keeps them, so
 * "Express Lift" stays "express lift".
 */
export function nameWords(name: string): string[] {
  const words = name
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/\(([uml])\)/g, (_, s: string) => ` ${SECTIONS[s]} `)
    .replace(/\blift\s*line\b/g, "liftline")
    .replace(/\bhigh[\s-]*speed\b/g, "express")
    .replace(/\b(\d+)(?:st|nd|rd|th)\b/g, "$1")
    .replace(/&/g, " and ")
    .replace(/(\d)([a-z])/g, "$1 $2")
    .replace(/([a-z])(\d)/g, "$1 $2")
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .flatMap((word) => (/^\d+$/.test(word) ? numberToWords(Number(word)).split(" ") : [word]))
    .map((word) => ALIASES[word] ?? word);
  const kept = words.filter((word) => !STRIPPED.has(word));
  return kept.length ? kept : words;
}

/** `nameWords` joined by spaces: "American Eagle Express Lift" and "Lift 6" become "american eagle" and "six". */
export function normalizeName(name: string): string {
  return nameWords(name).join(" ");
}

/** The words run together, so "Super Bee" and "SuperBee", or "Black Jack" and "Blackjack", are one key. */
export function nameKey(name: string): string {
  return nameWords(name).join("");
}

function withinOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** Same word, allowing one typo in words of five letters or more ("Endeavour" and "Endeavor"). */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  return Math.min(a.length, b.length) >= 5 && withinOneEdit(a, b);
}

/** Words that locate or describe a trail without naming it. They count half when scoring. */
const GENERIC = new Set([
  "upper",
  "lower",
  "middle",
  "mid",
  "north",
  "south",
  "east",
  "west",
  "run",
  "trail",
  "road",
  "way",
  "lane",
  "glade",
  "glades",
  "bowl",
  "park",
  "gondola",
  "access",
  "cutoff",
  "traverse",
  "catwalk",
  "of",
  "and",
  "a",
]);

const weight = (word: string) => (GENERIC.has(word) ? 0.5 : 1);

/**
 * Token-set similarity of two word lists, from 0 to 1: the weighted Dice coefficient over words
 * that are the same up to one typo. Generic words ("upper", "run", "bowl") weigh half, so "Upper
 * Fred" and "Upper Jim" don't look alike. Zero unless at least one non-generic word is shared.
 */
export function wordSimilarity(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const used = new Set<number>();
  let shared = 0;
  let distinctive = false;
  for (const word of a) {
    const j = b.findIndex((other, k) => !used.has(k) && sameWord(word, other));
    if (j === -1) continue;
    used.add(j);
    shared += weight(word);
    if (!GENERIC.has(word)) distinctive = true;
  }
  if (!distinctive) return 0;
  const total = (words: readonly string[]) => words.reduce((sum, w) => sum + weight(w), 0);
  return (2 * shared) / (total(a) + total(b));
}

/** `wordSimilarity` of two names. */
export function nameSimilarity(a: string, b: string): number {
  return wordSimilarity(nameWords(a), nameWords(b));
}
