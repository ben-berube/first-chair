"use client";

import { useEffect, useState } from "react";

import type { ResortCamerasResponse } from "./read";

export const camerasUrl = (slug: string) => `/api/resorts/${encodeURIComponent(slug)}/cameras`;

export type ResortCamerasState = {
  slug: string | null;
  /** True until the answer for `slug` arrives. */
  loading: boolean;
  data: ResortCamerasResponse | null;
  error: boolean;
};

type Loaded = { slug: string; data: ResortCamerasResponse | null };

/** The resort's webcam registry, fetched once per resort; it only changes with a deploy. */
export function useResortCameras(slug: string | undefined): ResortCamerasState {
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!slug) return;
    const controller = new AbortController();
    fetch(camerasUrl(slug), { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`cameras ${res.status}`);
        return (await res.json()) as ResortCamerasResponse;
      })
      .then(
        (data) => setLoaded({ slug, data }),
        () => {
          if (!controller.signal.aborted) setLoaded({ slug, data: null });
        },
      );
    return () => controller.abort();
  }, [slug]);

  const current = slug && loaded?.slug === slug ? loaded : null;
  return {
    slug: slug ?? null,
    loading: Boolean(slug) && !current,
    data: current?.data ?? null,
    error: Boolean(current) && !current?.data,
  };
}
