/** An OpenSkiData source reference. Loose, so callers holding parsed GeoJSON need no casts. */
export type FeatureSource = { type: string; id: string | number };

export type IdentifiedFeature = { id: string; sources?: readonly FeatureSource[] };

/**
 * The feature's identity across OpenSkiData builds: its lowest OpenStreetMap source id, then a Skimap.org id, and
 * only failing both the build's content hash.
 */
export function stableFeatureId(props: IdentifiedFeature): string {
  const sources = props.sources ?? [];
  const osm = sources
    .filter((s) => s.type === "openstreetmap")
    .map((s) => String(s.id))
    .sort();
  if (osm[0]) return osm[0];
  const skimap = sources.find((s) => s.type === "skimap.org");
  return skimap ? `skimap.org/${skimap.id}` : props.id;
}

/**
 * Ids for one resort's runs, or its lifts. Two that share a lowest source id fall back to all their source ids, and
 * any remaining clash gets a `~2` suffix. The map and the status matcher both use this, so their ids agree.
 */
export function assignFeatureIds(props: readonly IdentifiedFeature[]): string[] {
  const first = props.map(stableFeatureId);
  const counts = new Map<string, number>();
  for (const id of first) counts.set(id, (counts.get(id) ?? 0) + 1);
  const taken = new Set<string>();
  return first.map((id, i) => {
    let out = id;
    if (counts.get(id)! > 1) {
      const all = (props[i]!.sources ?? []).map(
        (s) => `${s.type === "openstreetmap" ? "" : `${s.type}/`}${s.id}`,
      );
      out = all.length > 1 ? all.sort().join("+") : id;
    }
    let n = 2;
    const base = out;
    while (taken.has(out)) out = `${base}~${n++}`;
    taken.add(out);
    return out;
  });
}
