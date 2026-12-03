import type { PointName } from "@firstchair/weather";

import type { NextStorm } from "./schema";

const HOUR_MS = 60 * 60 * 1000;

/** How far ahead to look, and what counts: more than 5 cm in some 12 hours. */
export const STORM_HORIZON_HOURS = 72;
export const STORM_WINDOW_HOURS = 12;
export const STORM_THRESHOLD_CM = 5;
/** Below this an hour counts as dry when finding where a storm starts and ends. */
const SNOWING_CM = 0.1;

/** Centimeters that fell in the hour ending at `ts`, as Open-Meteo reports snowfall. */
type SnowHour = { ts: string; snowfallCm: number | null };

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Scans the hours after `from` (72 of them, or fewer if the forecast ends sooner) for the first 12-hour window with
 * more than 5 cm, then widens it to the run of snowy hours around it. Dry when no window qualifies; unknown with no
 * hours to scan.
 */
export function findNextStorm(
  hours: readonly SnowHour[],
  from: number,
  point: PointName,
): NextStorm {
  const horizon = from + STORM_HORIZON_HOURS * HOUR_MS;
  const ahead = hours
    .map((h) => ({ end: Date.parse(h.ts), cm: Math.max(0, h.snowfallCm ?? 0) }))
    .filter((h) => h.end > from && h.end <= horizon)
    .sort((a, b) => a.end - b.end);
  const last = ahead.at(-1);
  if (!last) return { kind: "unknown" };

  const model = { point, source: "open-meteo", estimate: true } as const;
  const windowSum = (i: number) =>
    ahead.slice(i, i + STORM_WINDOW_HOURS).reduce((sum, h) => sum + h.cm, 0);

  const first = ahead.findIndex((_, i) => windowSum(i) > STORM_THRESHOLD_CM);
  if (first === -1) {
    return {
      kind: "dry",
      through: new Date(last.end).toISOString(),
      total: round1(ahead.reduce((sum, h) => sum + h.cm, 0)),
      ...model,
    };
  }

  const snowing = (i: number) => (ahead[i]?.cm ?? 0) >= SNOWING_CM;
  let start = first;
  while (!snowing(start)) start++;
  while (start > 0 && snowing(start - 1)) start--;
  let end = first + STORM_WINDOW_HOURS - 1;
  end = Math.min(end, ahead.length - 1);
  while (end > start && !snowing(end)) end--;
  while (end < ahead.length - 1 && snowing(end + 1)) end++;

  let peak = 0;
  for (let i = start; i <= end; i++) peak = Math.max(peak, windowSum(i));
  const total = ahead.slice(start, end + 1).reduce((sum, h) => sum + h.cm, 0);
  return {
    kind: "storm",
    startsAt: new Date(ahead[start]!.end - HOUR_MS).toISOString(),
    endsAt: new Date(ahead[end]!.end).toISOString(),
    total: round1(total),
    peak12h: round1(peak),
    ...model,
  };
}
