import data from "../data/resorts.json";
import { RegistrySchema, type Resort, type ResortGroup, type Tier } from "./schema";

export * from "./schema";

const registry = RegistrySchema.parse(data);

export const RESORTS: readonly Resort[] = registry.resorts;
export const RESORT_GROUPS: Readonly<Record<string, ResortGroup>> = registry.groups;

const bySlug = new Map(RESORTS.map((r) => [r.slug, r]));

/** One Ikon destination per group (e.g. all four Aspen Snowmass mountains count once). */
export function destinationId(resort: Resort): string {
  return resort.group ?? resort.slug;
}

export function getResort(slug: string): Resort | undefined {
  return bySlug.get(slug);
}

export function listResorts(filter: { tier?: Tier; country?: string } = {}): Resort[] {
  const country = filter.country?.toUpperCase();
  return RESORTS.filter(
    (r) =>
      (filter.tier === undefined || r.tier === filter.tier) &&
      (country === undefined || r.country === country),
  );
}

const ALIASES: Record<string, string> = { mount: "mt", saint: "st", sankt: "st" };

function tokens(s: string): string[] {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((t) => ALIASES[t] ?? t);
}

const allPrefix = (query: string[], words: string[]) =>
  query.every((q) => words.some((w) => w.startsWith(q)));

const index = RESORTS.map((r) => {
  const name = tokens(r.name);
  const slugWords = tokens(r.slug);
  const groupWords = r.group
    ? [...tokens(r.group), ...tokens(RESORT_GROUPS[r.group]?.name ?? "")]
    : [];
  const other = [...tokens(r.region), ...(r.ikonCode ? tokens(r.ikonCode) : [])];
  return {
    resort: r,
    name,
    primary: [...name, ...slugWords, ...groupWords],
    all: [...name, ...slugWords, ...groupWords, ...other],
  };
});

/**
 * Case- and accent-insensitive search over name, slug, group, region, and Ikon code.
 * Best matches first: exact name or slug, then name prefix, then word prefixes.
 */
export function searchResorts(query: string, { limit }: { limit?: number } = {}): Resort[] {
  const q = tokens(query);
  if (q.length === 0) return [];
  const joined = q.join(" ");
  const scored: { resort: Resort; score: number }[] = [];
  for (const entry of index) {
    const name = entry.name.join(" ");
    let score = 0;
    if (name === joined || entry.resort.slug === q.join("-")) score = 4;
    else if (name.startsWith(joined)) score = 3;
    else if (allPrefix(q, entry.primary)) score = 2;
    else if (allPrefix(q, entry.all)) score = 1;
    if (score > 0) scored.push({ resort: entry.resort, score });
  }
  scored.sort((a, b) => b.score - a.score);
  const results = scored.map((s) => s.resort);
  return limit === undefined ? results : results.slice(0, limit);
}
