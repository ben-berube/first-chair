"use client";

import { useEffect, useMemo, useState } from "react";

import { indexByFeature, type LiveStatusIndex } from "./live";
import type { ResortStatusResponse } from "./read";

/** The API is cached at the edge for 60 seconds, so polling faster would only reread the same answer. */
export const STATUS_POLL_MS = 60_000;

export const statusUrl = (slug: string) => `/api/resorts/${encodeURIComponent(slug)}/status`;

export type PageVisibility = {
  visible(): boolean;
  subscribe(onChange: () => void): () => void;
};

export type StatusPollResult =
  { ok: true; data: ResortStatusResponse } | { ok: false; error: unknown };

/**
 * Fetches a resort's status now and every `intervalMs` while the page is visible. Hidden, it stops; shown again, it
 * fetches right away if the last fetch is older than the interval. Returns a stop function.
 */
export function pollResortStatus(
  slug: string,
  onResult: (result: StatusPollResult) => void,
  {
    fetcher = (...args) => fetch(...args),
    visibility,
    intervalMs = STATUS_POLL_MS,
  }: { fetcher?: typeof fetch; visibility: PageVisibility; intervalMs?: number },
): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: AbortController | null = null;
  let lastStartedAt = Number.NEGATIVE_INFINITY;

  const schedule = (delayMs: number) => {
    clearTimeout(timer);
    if (!stopped && visibility.visible()) timer = setTimeout(poll, delayMs);
  };

  async function poll() {
    clearTimeout(timer);
    inFlight?.abort();
    const controller = new AbortController();
    inFlight = controller;
    lastStartedAt = Date.now();
    let result: StatusPollResult;
    try {
      const res = await fetcher(statusUrl(slug), { signal: controller.signal });
      if (!res.ok) throw new Error(`status ${res.status}`);
      result = { ok: true, data: (await res.json()) as ResortStatusResponse };
    } catch (error) {
      result = { ok: false, error };
    }
    if (stopped || controller.signal.aborted) return;
    inFlight = null;
    onResult(result);
    schedule(intervalMs);
  }

  const unsubscribe = visibility.subscribe(() => {
    if (!visibility.visible()) {
      clearTimeout(timer);
      return;
    }
    if (inFlight) return;
    const elapsed = Date.now() - lastStartedAt;
    if (elapsed >= intervalMs) void poll();
    else schedule(intervalMs - elapsed);
  });
  void poll();

  return () => {
    stopped = true;
    clearTimeout(timer);
    inFlight?.abort();
    unsubscribe();
  };
}

const documentVisibility: PageVisibility = {
  visible: () => document.visibilityState === "visible",
  subscribe(onChange) {
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  },
};

export type ResortStatusState = {
  slug: string | null;
  /** True until the first answer for `slug` arrives. Nothing from another resort is ever shown meanwhile. */
  loading: boolean;
  /** The latest answer for `slug`. Kept through a failed poll, null if none has succeeded. */
  data: ResortStatusResponse | null;
  /** `data` keyed by map feature id. */
  index: LiveStatusIndex | null;
  /** The latest poll failed. */
  error: boolean;
};

type Loaded = { slug: string; data: ResortStatusResponse | null; error: boolean };

/** Live lift, trail, and snow status for the resort on screen, polled every 60 seconds while the page is visible. */
export function useResortStatus(slug: string | undefined): ResortStatusState {
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!slug) return;
    return pollResortStatus(
      slug,
      (result) =>
        setLoaded((prev) =>
          result.ok
            ? { slug, data: result.data, error: false }
            : { slug, data: prev?.slug === slug ? prev.data : null, error: true },
        ),
      { visibility: documentVisibility },
    );
  }, [slug]);

  const current = slug && loaded?.slug === slug ? loaded : null;
  const data = current?.data ?? null;
  const index = useMemo(() => (data ? indexByFeature(data) : null), [data]);
  return {
    slug: slug ?? null,
    loading: Boolean(slug) && !current,
    data,
    index,
    error: current?.error ?? false,
  };
}
