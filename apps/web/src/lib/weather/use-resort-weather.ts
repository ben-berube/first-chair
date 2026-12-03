"use client";

import { createSnowModel, type SnowModel } from "@firstchair/weather/snow";
import { createWindModel, type WindModel } from "@firstchair/weather/wind";
import { useEffect, useMemo, useState } from "react";

import type { ResortWeatherResponse } from "./read";

/** The weather job runs hourly and the API is cached for 5 minutes; a 10-minute refresh is plenty. */
export const WEATHER_POLL_MS = 10 * 60_000;

export const weatherUrl = (slug: string) => `/api/resorts/${encodeURIComponent(slug)}/weather`;

export type ResortWeatherState = {
  slug: string | null;
  /** True until the first answer for `slug` arrives. */
  loading: boolean;
  /** The latest answer for `slug`, kept through a failed refresh. */
  data: ResortWeatherResponse | null;
  /** Snow accumulation model built from `data`'s hourly snowfall at base, mid, and summit. */
  snow: SnowModel | null;
  /** Wind model built from `data`'s hourly wind speed, gusts, and direction at base, mid, and summit. */
  wind: WindModel | null;
  error: boolean;
};

export function snowModelFor(data: ResortWeatherResponse): SnowModel {
  return createSnowModel(
    data.points.map((p) => ({ point: p.point, elevationM: p.elevationM, hours: p.hourly })),
  );
}

export function windModelFor(data: ResortWeatherResponse): WindModel {
  return createWindModel(
    data.points.map((p) => ({ point: p.point, elevationM: p.elevationM, hours: p.hourly })),
  );
}

type Loaded = { slug: string; data: ResortWeatherResponse | null; error: boolean };

const browserFetch: typeof fetch = (...args) => fetch(...args);

/** Hourly weather and the snow model for the resort on screen, refreshed every 10 minutes while the page is visible. */
export function useResortWeather(
  slug: string | undefined,
  fetcher: typeof fetch = browserFetch,
): ResortWeatherState {
  const [loaded, setLoaded] = useState<Loaded | null>(null);

  useEffect(() => {
    if (!slug) return;
    let controller: AbortController | null = null;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      controller?.abort();
      const current = new AbortController();
      controller = current;
      try {
        const res = await fetcher(weatherUrl(slug), { signal: current.signal });
        if (!res.ok) throw new Error(`weather ${res.status}`);
        const data = (await res.json()) as ResortWeatherResponse;
        if (!current.signal.aborted) setLoaded({ slug, data, error: false });
      } catch {
        if (current.signal.aborted) return;
        setLoaded((prev) => ({
          slug,
          data: prev?.slug === slug ? prev.data : null,
          error: true,
        }));
      }
    };
    void load();
    const timer = setInterval(() => void load(), WEATHER_POLL_MS);
    return () => {
      clearInterval(timer);
      controller?.abort();
    };
  }, [slug, fetcher]);

  const current = slug && loaded?.slug === slug ? loaded : null;
  const data = current?.data ?? null;
  const snow = useMemo(() => (data ? snowModelFor(data) : null), [data]);
  const wind = useMemo(() => (data ? windModelFor(data) : null), [data]);
  return {
    slug: slug ?? null,
    loading: Boolean(slug) && !current,
    data,
    snow,
    wind,
    error: current?.error ?? false,
  };
}
