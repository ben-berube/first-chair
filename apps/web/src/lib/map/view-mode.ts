/** The three looks the same mountain can be drawn in, in switcher and hotkey order. */
export const VIEW_MODES = ["wireframe", "alpine", "tactical"] as const;
export type ViewMode = (typeof VIEW_MODES)[number];

/** Satellite imagery, the look a plain resort URL opens in. */
export const DEFAULT_VIEW_MODE: ViewMode = "tactical";

export const VIEW_MODE_LABEL: Record<ViewMode, string> = {
  wireframe: "Wireframe",
  alpine: "Alpine Art",
  tactical: "Tactical",
};

export const VIEW_MODE_HOTKEY: Record<ViewMode, string> = {
  wireframe: "1",
  alpine: "2",
  tactical: "3",
};

/** How long the old frame takes to fade out over the new one. */
export const VIEW_MODE_FADE_MS = 240;

export const isViewMode = (v: unknown): v is ViewMode =>
  typeof v === "string" && (VIEW_MODES as readonly string[]).includes(v);

export function parseViewMode(value: string | null | undefined): ViewMode | null {
  const v = value?.trim().toLowerCase();
  return isViewMode(v) ? v : null;
}

export function viewModeForKey(key: string): ViewMode | null {
  return VIEW_MODES.find((m) => VIEW_MODE_HOTKEY[m] === key) ?? null;
}

/** Text fields, selects, and anything editable keep their digits; hotkeys only fire outside them. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (typeof Element === "undefined" || !(target instanceof Element)) return false;
  if (target.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']"))
    return true;
  return target instanceof HTMLElement && target.isContentEditable;
}

/** The mode a 1/2/3 keypress asks for, or null when it should be left alone. */
export function viewModeHotkey(e: {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
  repeat: boolean;
  target: EventTarget | null;
}): ViewMode | null {
  if (e.defaultPrevented || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return null;
  if (isTypingTarget(e.target)) return null;
  return viewModeForKey(e.key);
}
