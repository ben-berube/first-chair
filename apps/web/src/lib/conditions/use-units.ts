"use client";

import { useCallback, useSyncExternalStore } from "react";

import type { UnitSystem } from "./schema";
import { parseUnitSystem } from "./units";

export const UNITS_STORAGE_KEY = "firstchair:units";
/** `storage` only fires in other tabs; this tells this tab's other readers. */
const LOCAL_EVENT = "firstchair:units";

/** The last choice made in this page, for when local storage is unavailable. */
let chosen: UnitSystem | null = null;

function read(): UnitSystem | null {
  try {
    return parseUnitSystem(window.localStorage.getItem(UNITS_STORAGE_KEY)) ?? chosen;
  } catch {
    return chosen;
  }
}

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === UNITS_STORAGE_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(LOCAL_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(LOCAL_EVENT, onChange);
  };
}

/** The reader's chosen units, kept in local storage across resorts and visits, or `fallback` until they choose. */
export function useUnitSystem(fallback: UnitSystem): [UnitSystem, (system: UnitSystem) => void] {
  const stored = useSyncExternalStore(subscribe, read, () => null);
  const set = useCallback((system: UnitSystem) => {
    chosen = system;
    try {
      window.localStorage.setItem(UNITS_STORAGE_KEY, system);
    } catch {
      // Private mode or a full quota: the choice lasts until the page closes.
    }
    window.dispatchEvent(new Event(LOCAL_EVENT));
  }, []);
  return [stored ?? fallback, set];
}
