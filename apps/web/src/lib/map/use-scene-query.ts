"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

import { parseSceneQuery, writeSceneQuery, type SceneQuery } from "./layer-state";

const CHANGE_EVENT = "firstchair:scene-query";

function subscribe(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

/**
 * Layer toggles and the pinned feature, kept in the URL so a view can be shared. Reads `location.search` directly
 * instead of useSearchParams, which would need a Suspense boundary around the statically rendered resort pages.
 */
export function useSceneQuery(): [SceneQuery, (next: SceneQuery) => void] {
  const search = useSyncExternalStore(
    subscribe,
    () => window.location.search,
    () => "",
  );
  const query = useMemo(() => parseSceneQuery(search), [search]);
  const setQuery = useCallback((next: SceneQuery) => {
    const { pathname, search: current, hash } = window.location;
    const nextSearch = writeSceneQuery(current, next);
    if (nextSearch === current) return;
    // Next.js syncs its router with native replaceState, so links and navigation see the new query.
    window.history.replaceState(null, "", `${pathname}${nextSearch}${hash}`);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);
  return [query, setQuery];
}
