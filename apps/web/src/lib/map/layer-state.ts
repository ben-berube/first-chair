import { DIFFICULTIES, type Difficulty } from "./resort-features";
import { DEFAULT_VIEW_MODE, parseViewMode, type ViewMode } from "./view-mode";

/** What the left rail can switch off: each run difficulty, all lifts, the name labels, and the webcam billboards. */
export const LAYER_KEYS = [...DIFFICULTIES, "lifts", "labels", "cameras"] as const;
export type LayerKey = Difficulty | "lifts" | "labels" | "cameras";

/** The wind overlay: chosen on or off, or left to the weather (on unless the day is calm). */
export type WindPreference = "auto" | "on" | "off";

export type SceneQuery = {
  /** Layers switched off. Everything is on by default, so a plain resort URL shows it all. */
  hidden: ReadonlySet<LayerKey>;
  /** The feature pinned in the left rail, by stable id. */
  selected: string | null;
  /** The map's look. The default is left out of the URL. */
  view: ViewMode;
  /** The wind overlay's switch. Auto is left out of the URL. */
  wind: WindPreference;
};

export const SCENE_PARAMS = {
  hidden: "hide",
  selected: "feature",
  view: "view",
  wind: "wind",
} as const;

const isLayerKey = (v: string): v is LayerKey => (LAYER_KEYS as readonly string[]).includes(v);

/** Flipping wind to what auto would pick anyway hands it back to auto, so `?wind=` only records a real override. */
export function nextWindPreference(visible: boolean, autoOn: boolean): WindPreference {
  const next = !visible;
  if (next === autoOn) return "auto";
  return next ? "on" : "off";
}

function parseWind(raw: string | null): WindPreference {
  const v = raw?.trim().toLowerCase();
  return v === "on" || v === "off" ? v : "auto";
}

export function parseSceneQuery(search: string): SceneQuery {
  const params = new URLSearchParams(search);
  const hidden = new Set<LayerKey>();
  for (const part of (params.get(SCENE_PARAMS.hidden) ?? "").split(",")) {
    const key = part.trim();
    if (isLayerKey(key)) hidden.add(key);
  }
  const selected = params.get(SCENE_PARAMS.selected)?.trim() || null;
  const view = parseViewMode(params.get(SCENE_PARAMS.view)) ?? DEFAULT_VIEW_MODE;
  return { hidden, selected, view, wind: parseWind(params.get(SCENE_PARAMS.wind)) };
}

/** `search` with only the view param replaced, e.g. for a link that keeps the current look. */
export function writeViewParam(search: string, view: ViewMode): string {
  const params = new URLSearchParams(search);
  if (view === DEFAULT_VIEW_MODE) params.delete(SCENE_PARAMS.view);
  else params.set(SCENE_PARAMS.view, view);
  const out = params.toString().replaceAll("%2C", ",").replaceAll("%2F", "/");
  return out ? `?${out}` : "";
}

/** `search` with the scene's params replaced, in a stable order, leaving every other param alone. */
export function writeSceneQuery(search: string, query: SceneQuery): string {
  const params = new URLSearchParams(search);
  const hidden = LAYER_KEYS.filter((k) => query.hidden.has(k));
  if (hidden.length > 0) params.set(SCENE_PARAMS.hidden, hidden.join(","));
  else params.delete(SCENE_PARAMS.hidden);
  if (query.selected) params.set(SCENE_PARAMS.selected, query.selected);
  else params.delete(SCENE_PARAMS.selected);
  if (query.wind === "auto") params.delete(SCENE_PARAMS.wind);
  else params.set(SCENE_PARAMS.wind, query.wind);
  return writeViewParam(params.toString(), query.view);
}

export function toggleLayer(hidden: ReadonlySet<LayerKey>, key: LayerKey): Set<LayerKey> {
  const next = new Set(hidden);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return next;
}
