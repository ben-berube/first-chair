"use client";

import { useEffect, useSyncExternalStore } from "react";

import { defaultRange, timelineStore, type TimelineState, type TimelineStore } from "./store";
import { parseTimeParam, writeTimeParam } from "./url";

/** Debounce for writing `?t=` while scrubbing or stepping; playback writes once, when it stops. */
const URL_WRITE_MS = 250;

/**
 * A slice of the timeline. `select` must return a primitive or a value that is stable between changes, since every
 * new value re-renders: select `playing`, or `t` floored to the hour, rather than building an object.
 */
export function useTimeline<T>(
  select: (state: TimelineState) => T,
  store: TimelineStore = timelineStore,
): T {
  return useSyncExternalStore(
    store.subscribe,
    () => select(store.getState()),
    () => select(store.getState()),
  );
}

/**
 * Keeps the timeline and `?t=` in step for the resort on screen. Opening a resort restores `?t=` (or the present),
 * and scrubbing, stepping, or pausing writes the moment back so it can be shared.
 */
export function useTimelineUrl(slug: string | null, store: TimelineStore = timelineStore) {
  useEffect(() => {
    if (!slug) {
      store.pause("api");
      return;
    }
    const now = Date.now();
    store.pause("api");
    store.setRange(defaultRange(now));
    store.setTime(parseTimeParam(window.location.search) ?? now, "url");

    let timer: ReturnType<typeof setTimeout> | undefined;
    const write = () => {
      clearTimeout(timer);
      const { pathname, search, hash } = window.location;
      const next = writeTimeParam(search, store.getState().t.getTime());
      if (next === search) return;
      // Next.js syncs its router with native replaceState, so links and navigation see the new query.
      window.history.replaceState(null, "", `${pathname}${next}${hash}`);
    };
    const offTime = store.on("time", ({ cause }) => {
      if (cause === "play" || cause === "range" || cause === "url") return;
      clearTimeout(timer);
      timer = setTimeout(write, URL_WRITE_MS);
    });
    const offPause = store.on("pause", ({ reason }) => {
      if (reason !== "api") write();
    });
    return () => {
      clearTimeout(timer);
      offTime();
      offPause();
    };
  }, [slug, store]);
}
