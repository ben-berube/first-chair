"use client";

import type { Resort } from "@firstchair/resorts";
import { useMemo } from "react";

import type { ResortStatusState } from "@/lib/status/use-resort-status";
import type { TimelineState } from "@/lib/timeline/store";
import { useTimeline } from "@/lib/timeline/use-timeline";
import type { ResortWeatherState } from "@/lib/weather/use-resort-weather";
import { riskMoment } from "@/lib/wind/use-wind-overlay";

import { composeConditions, isNearNow } from "./compose";
import type { Conditions } from "./schema";

/**
 * The moment the panel describes: the timeline's present while the scrubber is near it, so report numbers show, and
 * otherwise the scrubbed moment at the quarter hour, the same step the wind rose reads, so playback re-renders the
 * panel a few times an hour of timeline rather than every frame.
 */
const selectMoment = (s: TimelineState) => {
  const t = s.t.getTime();
  return isNearNow(t, s.range.now) ? s.range.now : riskMoment(t);
};
const selectNow = (s: TimelineState) => s.range.now;

/** The Conditions panel's document at the timeline moment, from the weather and status the page already polls. */
export function useConditions(
  resort: Resort | undefined,
  weather: ResortWeatherState,
  status: ResortStatusState,
): Conditions | null {
  const at = useTimeline(selectMoment);
  const now = useTimeline(selectNow);
  const slug = resort?.slug;
  const weatherData = weather.slug === slug ? weather.data : null;
  const snow = weather.slug === slug ? weather.snow : null;
  const wind = weather.slug === slug ? weather.wind : null;
  const statusData = status.slug === slug ? status.data : null;
  return useMemo(
    () =>
      resort && weatherData
        ? composeConditions({
            resort,
            status: statusData,
            weather: weatherData,
            models: { snow, wind },
            at,
            now,
          })
        : null,
    [resort, weatherData, snow, wind, statusData, at, now],
  );
}
