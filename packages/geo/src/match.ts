import type { Resort } from "@firstchair/resorts/schema";
import type { BBox, Geometry, Position } from "./geojson.ts";
import { bboxContains, bboxOf, bufferBBox, distanceKm, isPolygonal } from "./geometry.ts";
import type { SkiAreaFeature, SkiAreaStatistics } from "./openskidata/types.ts";

export type MatchableResort = Pick<
  Resort,
  "slug" | "name" | "center" | "weatherPoints" | "openSkiData"
>;

export type SkiAreaCandidate = {
  id: string;
  name: string | null;
  aliases: string[][];
  activities: string[];
  /** False for areas that are only a lift, a tubing hill, or a skimap.org placeholder. */
  hasRuns: boolean;
  geometry: Geometry;
  bbox: BBox;
  wikidataId?: string;
  osmIds: string[];
};

export type MatchReason = "wikidata" | "osm" | "pinned" | "name" | "inside" | "nearby";
export type MatchMethod = "registry-id" | "name" | "anchor" | "unmatched";

export type MatchedArea = {
  id: string;
  name: string | null;
  wikidataId?: string;
  osmIds: string[];
  distanceKm: number;
  reason: MatchReason;
};

export type ResortMatch = {
  slug: string;
  method: MatchMethod;
  areas: MatchedArea[];
  /** Closest candidates, for the unmatched report. */
  nearest: { id: string; name: string | null; distanceKm: number }[];
};

export type MatchOptions = {
  /** A candidate ski area must offer one of these activities. */
  activities?: readonly string[];
  /** Ignore wikidataId, osmIds, and skiAreaIds already in the registry. */
  rematch?: boolean;
};

/** Name matches must lie within this distance of the resort's center or a weather point. */
export const NAME_MATCH_MAX_KM = 15;
/** Registry Wikidata/OSM ids only match ski areas this close. */
export const REGISTRY_ID_MAX_KM = 50;
/** With no name match, ski areas this close to a resort point are taken as the resort. */
export const NEARBY_MATCH_MAX_KM = 1;
/** Ski areas scoring within this margin of the best name score are kept as part of the resort. */
const NAME_SCORE_MARGIN = 0.2;

const STOPWORDS = new Set([
  "ski",
  "skiing",
  "area",
  "areas",
  "resort",
  "resorts",
  "mountain",
  "mountains",
  "mount",
  "mt",
  "the",
  "at",
  "of",
  "and",
  "de",
  "du",
  "des",
  "la",
  "le",
  "les",
  "di",
  "del",
  "station",
  "mont",
  "blanc",
  "park",
  "center",
  "centre",
]);

const ALIASES: Record<string, string> = { saint: "st", sankt: "st" };

export function nameTokens(name: string): string[] {
  const tokens = name
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/['’]/g, "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((t) => t && !STOPWORDS.has(t))
    .map((t) => ALIASES[t] ?? t);
  return [...new Set(tokens)];
}

/** Splits "富良野スキー場, Furano ski resort" into one token list per alias, plus the whole name. */
function aliasTokens(name: string | null): string[][] {
  if (!name) return [];
  const parts = [name, ...(name.includes(",") ? name.split(",") : [])];
  return parts.map(nameTokens).filter((t) => t.length > 0);
}

function sameToken(a: string, b: string): boolean {
  if (a === b) return true;
  const min = Math.min(a.length, b.length);
  if (min < 5) return false;
  let prefix = 0;
  while (prefix < min && a[prefix] === b[prefix]) prefix++;
  return prefix >= Math.max(5, min - 2);
}

/**
 * Similarity of two token lists: overlap coefficient plus Jaccard index (0 to 2).
 * Returns 0 unless at least half of the shorter name is shared.
 */
export function tokenScore(a: readonly string[], b: readonly string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  if (a.join("") === b.join("")) return 2;
  const shared = a.filter((t) => b.some((u) => sameToken(t, u))).length;
  const overlap = shared / Math.min(a.length, b.length);
  const jaccard = shared / (a.length + b.length - shared);
  return overlap >= 0.5 && jaccard >= 0.2 ? overlap + jaccard : 0;
}

export function nameScore(resortName: string, areaName: string | null): number {
  const resortTokens = nameTokens(resortName);
  return Math.max(0, ...aliasTokens(areaName).map((t) => tokenScore(resortTokens, t)));
}

function countRuns(stats: SkiAreaStatistics | null | undefined): number {
  let n = 0;
  for (const activity of Object.values(stats?.runs?.byActivity ?? {})) {
    for (const d of Object.values(activity.byDifficulty ?? {})) n += d.count ?? 0;
  }
  return n;
}

export function osmIdsOf(sources: readonly { type: string; id: string | number }[]): string[] {
  return sources.filter((s) => s.type === "openstreetmap").map((s) => String(s.id));
}

export function indexSkiAreas(features: Iterable<SkiAreaFeature>): SkiAreaCandidate[] {
  const out: SkiAreaCandidate[] = [];
  for (const f of features) {
    const bbox = bboxOf([f.geometry]);
    if (!bbox) continue;
    const p = f.properties;
    out.push({
      id: p.id,
      name: p.name,
      aliases: aliasTokens(p.name),
      activities: p.activities ?? [],
      hasRuns: countRuns(p.statistics) > 0,
      geometry: f.geometry,
      bbox,
      wikidataId: p.wikidataID ?? undefined,
      osmIds: osmIdsOf(p.sources ?? []),
    });
  }
  return out;
}

function resortPoints(r: MatchableResort): Position[] {
  const { base, mid, summit } = r.weatherPoints;
  return [r.center, base, summit, ...(mid ? [mid] : [])].map((p) => [p[0], p[1]]);
}

function toMatched(c: SkiAreaCandidate, distance: number, reason: MatchReason): MatchedArea {
  return {
    id: c.id,
    name: c.name,
    ...(c.wikidataId ? { wikidataId: c.wikidataId } : {}),
    osmIds: c.osmIds,
    distanceKm: Math.round(distance * 100) / 100,
    reason,
  };
}

/**
 * Picks the OpenSkiData ski areas that make up one registry resort. In order:
 * 1. ids already in the registry (Wikidata, OSM source ids, then current skiAreaIds);
 * 2. name similarity within NAME_MATCH_MAX_KM, plus polygons that contain a resort point;
 * 3. polygons containing a resort point, or areas within NEARBY_MATCH_MAX_KM.
 */
export function matchResort(
  resort: MatchableResort,
  areas: readonly SkiAreaCandidate[],
  options: MatchOptions = {},
): ResortMatch {
  const activities = options.activities ?? ["downhill"];
  const points = resortPoints(resort);
  const center = points[0]!;
  const ref = resort.openSkiData;

  const nearby: { area: SkiAreaCandidate; distance: number }[] = [];
  for (const area of areas) {
    if (!bboxContains(bufferBBox(area.bbox, REGISTRY_ID_MAX_KM), center)) continue;
    const distance = Math.min(...points.map((p) => distanceKm(p, area.geometry)));
    if (distance <= REGISTRY_ID_MAX_KM) nearby.push({ area, distance });
  }
  nearby.sort((a, b) => a.distance - b.distance);

  const usable = nearby.filter(
    ({ area }) => area.hasRuns && area.activities.some((a) => activities.includes(a)),
  );
  const nearest = usable.slice(0, 3).map(({ area, distance }) => ({
    id: area.id,
    name: area.name,
    distanceKm: Math.round(distance * 100) / 100,
  }));
  const result = (method: MatchMethod, picked: MatchedArea[]): ResortMatch => ({
    slug: resort.slug,
    method,
    areas: picked,
    nearest,
  });

  if (!options.rematch) {
    const osm = new Set(ref.osmIds ?? []);
    const pinned = new Set(ref.skiAreaIds);
    const byId: MatchedArea[] = [];
    for (const { area, distance } of nearby) {
      if (ref.wikidataId && area.wikidataId === ref.wikidataId) {
        byId.push(toMatched(area, distance, "wikidata"));
      } else if (area.osmIds.some((id) => osm.has(id))) {
        byId.push(toMatched(area, distance, "osm"));
      } else if (pinned.has(area.id)) {
        byId.push(toMatched(area, distance, "pinned"));
      }
    }
    if (byId.length > 0) return result("registry-id", byId);
  }

  const inside = usable.filter(
    ({ area, distance }) => distance === 0 && isPolygonal(area.geometry),
  );

  const scored = usable
    .filter(({ distance }) => distance <= NAME_MATCH_MAX_KM)
    .map((c) => ({ ...c, score: nameScore(resort.name, c.area.name) }))
    .filter((c) => c.score > 0);
  if (scored.length > 0) {
    const best = Math.max(...scored.map((c) => c.score));
    const picked = scored
      .filter((c) => c.score >= best - NAME_SCORE_MARGIN)
      .map((c) => toMatched(c.area, c.distance, "name"));
    for (const c of inside) {
      if (!picked.some((p) => p.id === c.area.id)) picked.push(toMatched(c.area, 0, "inside"));
    }
    return result("name", picked);
  }

  const anchored = usable
    .filter(({ distance }) => distance <= NEARBY_MATCH_MAX_KM)
    .map(({ area, distance }) =>
      toMatched(area, distance, distance === 0 && isPolygonal(area.geometry) ? "inside" : "nearby"),
    );
  if (anchored.length > 0) return result("anchor", anchored);

  return result("unmatched", []);
}

export function matchResorts(
  resorts: readonly MatchableResort[],
  areas: readonly SkiAreaCandidate[],
  options: MatchOptions = {},
): ResortMatch[] {
  return resorts.map((r) => matchResort(r, areas, options));
}

/** Ski area ids claimed by more than one resort, with the slugs that claim them. */
export function sharedSkiAreas(matches: readonly ResortMatch[]): Map<string, string[]> {
  const claims = new Map<string, string[]>();
  for (const m of matches) {
    for (const a of m.areas) claims.set(a.id, [...(claims.get(a.id) ?? []), m.slug]);
  }
  return new Map([...claims].filter(([, slugs]) => slugs.length > 1));
}
