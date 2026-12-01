import { DIFFICULTIES, type Difficulty } from "./resort-features";

/** What the left rail can switch off: each run difficulty, all lifts, and the name labels. */
export const LAYER_KEYS = [...DIFFICULTIES, "lifts", "labels"] as const;
export type LayerKey = Difficulty | "lifts" | "labels";

export type SceneQuery = {
  /** Layers switched off. Everything is on by default, so a plain resort URL shows it all. */
  hidden: ReadonlySet<LayerKey>;
  /** The feature pinned in the left rail, by stable id. */
  selected: string | null;
};

export const SCENE_PARAMS = { hidden: "hide", selected: "feature" } as const;

const isLayerKey = (v: string): v is LayerKey => (LAYER_KEYS as readonly string[]).includes(v);

export function parseSceneQuery(search: string): SceneQuery {
  const params = new URLSearchParams(search);
  const hidden = new Set<LayerKey>();
  for (const part of (params.get(SCENE_PARAMS.hidden) ?? "").split(",")) {
    const key = part.trim();
    if (isLayerKey(key)) hidden.add(key);
  }
  const selected = params.get(SCENE_PARAMS.selected)?.trim() || null;
  return { hidden, selected };
}

/** `search` with the scene's params replaced, in a stable order, leaving every other param alone. */
export function writeSceneQuery(search: string, query: SceneQuery): string {
  const params = new URLSearchParams(search);
  const hidden = LAYER_KEYS.filter((k) => query.hidden.has(k));
  if (hidden.length > 0) params.set(SCENE_PARAMS.hidden, hidden.join(","));
  else params.delete(SCENE_PARAMS.hidden);
  if (query.selected) params.set(SCENE_PARAMS.selected, query.selected);
  else params.delete(SCENE_PARAMS.selected);
  const out = params.toString().replaceAll("%2C", ",").replaceAll("%2F", "/");
  return out ? `?${out}` : "";
}

export function toggleLayer(hidden: ReadonlySet<LayerKey>, key: LayerKey): Set<LayerKey> {
  const next = new Set(hidden);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}
