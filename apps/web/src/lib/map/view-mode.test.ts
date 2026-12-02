import { describe, expect, it } from "vitest";

import {
  DEFAULT_VIEW_MODE,
  isTypingTarget,
  parseViewMode,
  VIEW_MODE_FADE_MS,
  VIEW_MODE_HOTKEY,
  VIEW_MODES,
  viewModeForKey,
  viewModeHotkey,
} from "./view-mode";

const key = (k: string, extra: Partial<Parameters<typeof viewModeHotkey>[0]> = {}) => ({
  key: k,
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  defaultPrevented: false,
  repeat: false,
  target: null,
  ...extra,
});

describe("view modes", () => {
  it("are wireframe, alpine, tactical on 1, 2, 3, opening in tactical", () => {
    expect(VIEW_MODES).toEqual(["wireframe", "alpine", "tactical"]);
    expect(VIEW_MODES.map((m) => VIEW_MODE_HOTKEY[m])).toEqual(["1", "2", "3"]);
    expect(DEFAULT_VIEW_MODE).toBe("tactical");
  });

  it("crossfades in under 300 ms", () => {
    expect(VIEW_MODE_FADE_MS).toBeLessThan(300);
  });

  it("parses URL values case-insensitively and rejects anything else", () => {
    expect(parseViewMode("wireframe")).toBe("wireframe");
    expect(parseViewMode(" Alpine ")).toBe("alpine");
    expect(parseViewMode("TACTICAL")).toBe("tactical");
    expect(parseViewMode("satellite")).toBeNull();
    expect(parseViewMode("")).toBeNull();
    expect(parseViewMode(null)).toBeNull();
    expect(parseViewMode(undefined)).toBeNull();
  });

  it("maps only 1, 2, 3 to modes", () => {
    expect(viewModeForKey("1")).toBe("wireframe");
    expect(viewModeForKey("2")).toBe("alpine");
    expect(viewModeForKey("3")).toBe("tactical");
    expect(viewModeForKey("4")).toBeNull();
    expect(viewModeForKey("a")).toBeNull();
  });
});

describe("viewModeHotkey", () => {
  it("switches on a bare digit", () => {
    expect(viewModeHotkey(key("2"))).toBe("alpine");
  });

  it("leaves modified, repeated, and already-handled keys alone", () => {
    expect(viewModeHotkey(key("1", { metaKey: true }))).toBeNull();
    expect(viewModeHotkey(key("1", { ctrlKey: true }))).toBeNull();
    expect(viewModeHotkey(key("1", { altKey: true }))).toBeNull();
    expect(viewModeHotkey(key("1", { repeat: true }))).toBeNull();
    expect(viewModeHotkey(key("1", { defaultPrevented: true }))).toBeNull();
  });

  it("treats non-elements as outside any text field", () => {
    expect(isTypingTarget(null)).toBe(false);
    expect(isTypingTarget({} as EventTarget)).toBe(false);
  });
});
