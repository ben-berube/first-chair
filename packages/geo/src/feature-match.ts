import { z } from "zod";

import { assignFeatureIds, type FeatureSource } from "./feature-id.ts";
import type { FeatureCollection } from "./geojson.ts";
import { nameKey, nameWords, wordSimilarity } from "./names.ts";

/** Feed names matched by token-set similarity need at least this score (0 to 1). */
export const FUZZY_MATCH_THRESHOLD = 0.6;

/** OpenStreetMap lifecycle states that lose to an operating feature of the same name. */
const INACTIVE = new Set(["proposed", "planned", "construction", "disused", "abandoned"]);

export type FeedKind = "lifts" | "trails";

/** One OpenSkiData run or lift, reduced to what matching needs. */
export type MatchFeature = {
  /** Stable id from `assignFeatureIds`: the same id the map draws the feature under. */
  id: string;
  name: string | null;
  status: string | null;
};

/** A resort's lifts and runs. Feed lifts only match lifts, and feed trails only match runs. */
export type FeatureIndex = Record<FeedKind, MatchFeature[]>;

type IndexedProperties = {
  id: string;
  name?: string | null;
  sources?: readonly FeatureSource[];
  status?: string | null;
};

function toMatchFeatures(fc: FeatureCollection<IndexedProperties> | null): MatchFeature[] {
  const props = (fc?.features ?? []).map((f) => f.properties);
  const ids = assignFeatureIds(props);
  return props.map((p, i) => ({
    id: ids[i]!,
    name: p.name?.trim() || null,
    status: p.status ?? null,
  }));
}

/** Builds the index from a resort's `lifts.geojson` and `runs.geojson`. */
export function featureIndex(files: {
  lifts: FeatureCollection<IndexedProperties> | null;
  runs: FeatureCollection<IndexedProperties> | null;
}): FeatureIndex {
  return { lifts: toMatchFeatures(files.lifts), trails: toMatchFeatures(files.runs) };
}

const MatchFeatureSchema = z.strictObject({
  id: z.string(),
  name: z.string().nullable(),
  status: z.string().nullable(),
});

/** A resort's `FeatureIndex` from one OpenSkiData build, saved so tests and reports run offline. */
export const FeatureSnapshotSchema = z.strictObject({
  build: z.string(),
  attribution: z.string(),
  lifts: z.array(MatchFeatureSchema),
  trails: z.array(MatchFeatureSchema),
});

export type FeatureSnapshot = z.infer<typeof FeatureSnapshotSchema>;

const OverrideSchema = z.strictObject({
  /** The feed's name for the item, so the file reads without looking up source ids. */
  name: z.string().trim().min(1),
  /** Feature ids to use. Empty means the item has no OpenStreetMap feature: don't guess one. */
  featureIds: z.array(z.string().trim().min(1)),
  note: z.string().trim().min(1).optional(),
});

/** A resort's `overrides.json`: feed `sourceId` to feature ids, for lifts and trails separately. */
export const NameOverridesSchema = z.strictObject({
  lifts: z.record(z.string(), OverrideSchema).default({}),
  trails: z.record(z.string(), OverrideSchema).default({}),
});

export type NameOverride = z.infer<typeof OverrideSchema>;
export type NameOverrides = z.infer<typeof NameOverridesSchema>;

export const NO_OVERRIDES: NameOverrides = { lifts: {}, trails: {} };

export type FeatureMatchMethod = "override" | "exact" | "fuzzy" | "none";

export type FeatureMatch = {
  sourceId: string;
  name: string;
  method: FeatureMatchMethod;
  /** The first of `featureIds`, or null when nothing matched. */
  featureId: string | null;
  /** Every feature the item covers: a signed trail is often several OpenStreetMap segments. */
  featureIds: string[];
  /** The OpenStreetMap name that matched, for exact and fuzzy matches. */
  featureName?: string;
  /** Similarity of a fuzzy match. */
  score?: number;
  /** Override ids that are no longer in this OpenSkiData build. The item was matched by name instead. */
  staleOverride?: string[];
};

export type FeedItem = { sourceId: string; name: string };

type NameGroup = { key: string; name: string; words: string[]; features: MatchFeature[] };

function groupByName(features: readonly MatchFeature[]): Map<string, NameGroup> {
  const groups = new Map<string, NameGroup>();
  for (const f of features) {
    if (!f.name) continue;
    const key = nameKey(f.name);
    if (!key) continue;
    const group = groups.get(key);
    if (group) group.features.push(f);
    else groups.set(key, { key, name: f.name, words: nameWords(f.name), features: [f] });
  }
  return groups;
}

/** Every feature of a name, minus proposed or abandoned ones when an operating one shares it. */
function pick(features: readonly MatchFeature[]): string[] {
  const active = features.filter((f) => !INACTIVE.has(f.status ?? ""));
  return (active.length ? active : features).map((f) => f.id).sort();
}

function matched(
  item: FeedItem,
  method: Exclude<FeatureMatchMethod, "none">,
  featureIds: string[],
  extra: Partial<FeatureMatch> = {},
): FeatureMatch {
  return {
    sourceId: item.sourceId,
    name: item.name,
    method,
    featureId: featureIds[0] ?? null,
    featureIds,
    ...extra,
  };
}

const unmatched = (item: FeedItem, extra: Partial<FeatureMatch> = {}): FeatureMatch => ({
  sourceId: item.sourceId,
  name: item.name,
  method: "none",
  featureId: null,
  featureIds: [],
  ...extra,
});

const isSubset = (a: readonly string[], b: readonly string[]) => a.every((w) => b.includes(w));

/**
 * Joins feed items to features of one kind. In order:
 * 1. the override for the item's `sourceId`, when any of its ids is in this build;
 * 2. exact normalized name (`nameKey`, so "Super Bee" is "SuperBee" and "Lift 6" is "Six");
 * 3. token-set similarity of at least `FUZZY_MATCH_THRESHOLD` against names no exact match
 *    claimed. A tie between names is only taken when the feed name is contained in each
 *    ("Enchanted Forest" for "Upper" and "Lower Enchanted Forest"); otherwise the item stays
 *    unmatched. When several feed names reach the same feature, only the best-scoring ones keep
 *    it, so "Mid Meadow" can take "Meadow" from "Scott Meadow".
 * A matched name covers every feature of that name in the resort, so a trail mapped as five
 * segments lights up all five.
 */
export function matchFeatures(
  items: readonly FeedItem[],
  features: readonly MatchFeature[],
  overrides: Readonly<Record<string, NameOverride>> = {},
  threshold = FUZZY_MATCH_THRESHOLD,
): FeatureMatch[] {
  const groups = groupByName(features);
  const known = new Set(features.map((f) => f.id));

  const claimed = new Set<string>();
  const stale = new Map<number, { staleOverride: string[] }>();
  const results: (FeatureMatch | null)[] = items.map((item, i) => {
    const override = overrides[item.sourceId];
    if (override) {
      if (override.featureIds.length === 0) return matched(item, "override", []);
      const present = override.featureIds.filter((id) => known.has(id));
      if (present.length > 0) return matched(item, "override", [...present].sort());
      stale.set(i, { staleOverride: override.featureIds });
    }
    const group = groups.get(nameKey(item.name));
    if (!group) return null;
    claimed.add(group.key);
    return matched(item, "exact", pick(group.features), {
      featureName: group.name,
      ...stale.get(i),
    });
  });

  const open = [...groups.values()].filter((g) => !claimed.has(g.key));
  const candidates = results.map((result, i) => {
    if (result) return null;
    const words = nameWords(items[i]!.name);
    let best = 0;
    let top: NameGroup[] = [];
    for (const g of open) {
      const score = wordSimilarity(words, g.words);
      if (score > best + EPSILON) {
        best = score;
        top = [g];
      } else if (score > 0 && Math.abs(score - best) <= EPSILON) {
        top.push(g);
      }
    }
    if (best < threshold || top.length === 0) return null;
    if (top.length > 1 && !top.every((g) => isSubset(words, g.words))) return null;
    return { best, top };
  });

  const strongest = new Map<string, number>();
  for (const c of candidates) {
    if (!c) continue;
    for (const g of c.top) strongest.set(g.key, Math.max(strongest.get(g.key) ?? 0, c.best));
  }

  return results.map((result, i) => {
    if (result) return result;
    const item = items[i]!;
    const extra = stale.get(i);
    const c = candidates[i];
    const top = c?.top.filter((g) => c.best >= strongest.get(g.key)! - EPSILON) ?? [];
    if (!c || top.length === 0) return unmatched(item, extra);
    const ids = top.flatMap((g) => pick(g.features)).sort();
    return matched(item, "fuzzy", ids, {
      featureName: top.map((g) => g.name).join(" + "),
      score: Math.round(c.best * 100) / 100,
      ...extra,
    });
  });
}

const EPSILON = 1e-9;

export type StatusMatches = Record<FeedKind, FeatureMatch[]>;

/** Matches an adapter's lifts and trails against a resort's features, overrides first. */
export function matchStatus(
  status: Record<FeedKind, readonly FeedItem[]>,
  index: FeatureIndex,
  overrides: NameOverrides = NO_OVERRIDES,
): StatusMatches {
  return {
    lifts: matchFeatures(status.lifts, index.lifts, overrides.lifts),
    trails: matchFeatures(status.trails, index.trails, overrides.trails),
  };
}

export type MatchCoverage = {
  total: number;
  matched: number;
  /** Matched share from 0 to 1; 1 when there is nothing to match. */
  ratio: number;
  byMethod: Record<FeatureMatchMethod, number>;
};

export function matchCoverage(matches: readonly FeatureMatch[]): MatchCoverage {
  const byMethod: Record<FeatureMatchMethod, number> = { override: 0, exact: 0, fuzzy: 0, none: 0 };
  let hit = 0;
  for (const m of matches) {
    byMethod[m.method]++;
    if (m.featureIds.length > 0) hit++;
  }
  return {
    total: matches.length,
    matched: hit,
    ratio: matches.length ? hit / matches.length : 1,
    byMethod,
  };
}

function bigrams(s: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2));
  return out;
}

/** Character-bigram Dice of two keys. Only ranks report candidates; matching never uses it. */
function spellingSimilarity(a: string, b: string): number {
  const x = bigrams(a);
  const y = bigrams(b);
  if (!x.length || !y.length) return 0;
  const pool = [...y];
  let shared = 0;
  for (const g of x) {
    const j = pool.indexOf(g);
    if (j !== -1) {
      shared++;
      pool.splice(j, 1);
    }
  }
  return (2 * shared) / (x.length + y.length);
}

export type NameCandidate = {
  name: string;
  featureIds: string[];
  /** Token-set similarity, then spelling similarity when no words are shared. */
  score: number;
};

/** The feature names closest to `name`, for filling in overrides. */
export function nearestNames(
  name: string,
  features: readonly MatchFeature[],
  limit = 3,
): NameCandidate[] {
  const words = nameWords(name);
  const key = nameKey(name);
  return [...groupByName(features).values()]
    .map((g) => {
      const byWords = wordSimilarity(words, g.words);
      const score = byWords > 0 ? byWords : spellingSimilarity(key, g.key) / 2;
      return { name: g.name, featureIds: pick(g.features), score: Math.round(score * 100) / 100 };
    })
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/** Named features no feed item matched: where a missing override usually points. */
export function unclaimedFeatures(
  features: readonly MatchFeature[],
  matches: readonly FeatureMatch[],
): MatchFeature[] {
  const used = new Set(matches.flatMap((m) => m.featureIds));
  return features.filter((f) => f.name && !used.has(f.id) && !INACTIVE.has(f.status ?? ""));
}
