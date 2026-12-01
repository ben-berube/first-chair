import type { Resort } from "@firstchair/resorts/schema";
import type { ResortMatch } from "./match.ts";

export type OpenSkiDataRef = Resort["openSkiData"];

const sortedUnique = (values: Iterable<string>) => [...new Set(values)].sort();

/**
 * The registry `openSkiData` value for a match, or undefined to leave the record alone
 * (unmatched resorts keep whatever was entered by hand).
 */
export function registryRef(
  existing: OpenSkiDataRef,
  match: ResortMatch,
): OpenSkiDataRef | undefined {
  if (match.method === "unmatched") return undefined;
  const wikidata = sortedUnique(match.areas.flatMap((a) => (a.wikidataId ? [a.wikidataId] : [])));
  const wikidataId = wikidata.length === 1 ? wikidata[0] : existing.wikidataId;
  const osmIds = sortedUnique(match.areas.flatMap((a) => a.osmIds));
  return {
    skiAreaIds: sortedUnique(match.areas.map((a) => a.id)),
    ...(wikidataId ? { wikidataId } : {}),
    ...(osmIds.length > 0 ? { osmIds } : {}),
  };
}

function closingBrace(text: string, open: number): number {
  let depth = 0;
  let inString = false;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i;
  }
  throw new Error("unbalanced braces in registry JSON");
}

/**
 * Replaces one resort's `openSkiData` object in the registry JSON text, leaving every other
 * byte alone so hand formatting survives. Run Prettier afterwards to wrap long lines.
 */
export function replaceOpenSkiData(text: string, slug: string, ref: OpenSkiDataRef): string {
  const slugAt = text.search(new RegExp(`"slug":\\s*"${slug}"`));
  if (slugAt < 0) throw new Error(`resort ${slug} not found in registry JSON`);
  const keyAt = text.indexOf('"openSkiData"', slugAt);
  const nextSlug = text.slice(slugAt + 1).search(/"slug":/);
  if (keyAt < 0 || (nextSlug >= 0 && keyAt > slugAt + 1 + nextSlug)) {
    throw new Error(`resort ${slug} has no openSkiData in registry JSON`);
  }
  const open = text.indexOf("{", keyAt);
  const close = closingBrace(text, open);
  return text.slice(0, open) + JSON.stringify(ref) + text.slice(close + 1);
}
