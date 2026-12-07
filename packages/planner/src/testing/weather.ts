import type { PointName, WeatherHourInput, WeatherPointInput } from "../types.ts";

const HOUR_MS = 60 * 60 * 1000;

export const FIXTURE_POINTS: readonly { point: PointName; elevationM: number }[] = [
  { point: "base", elevationM: 2900 },
  { point: "mid", elevationM: 3300 },
  { point: "summit", elevationM: 3700 },
];

/** Calm, clear, cold: what every hour is unless the scenario says otherwise. */
const CALM: Omit<WeatherHourInput, "ts"> = {
  snowfallCm: 0,
  temperatureC: -8,
  windSpeedKmh: 8,
  windGustsKmh: 14,
  windDirectionDeg: 270,
  cloudCoverPct: 10,
  weatherCode: 1,
};

/**
 * Hourly weather at each point from `from` to `to`, with whatever `at` says for each hour and elevation on top of a
 * calm, clear, cold default.
 */
export function hourlyWeather(input: {
  from: string;
  to: string;
  points?: readonly { point: PointName; elevationM: number }[];
  at: (ts: number, elevationM: number) => Partial<Omit<WeatherHourInput, "ts">>;
}): WeatherPointInput[] {
  const from = Math.floor(Date.parse(input.from) / HOUR_MS) * HOUR_MS;
  const to = Date.parse(input.to);
  return (input.points ?? FIXTURE_POINTS).map(({ point, elevationM }) => {
    const hours: WeatherHourInput[] = [];
    for (let ts = from; ts <= to; ts += HOUR_MS)
      hours.push({ ts, ...CALM, ...input.at(ts, elevationM) });
    return { point, elevationM, hours };
  });
}

/** More snow up high: about 0.6 at the base, 1 at mid, 1.2 at the summit. */
export const orographic = (elevationM: number) => 0.6 + (elevationM - 2900) / 1000;

export const within = (ts: number, from: string, to: string) =>
  ts > Date.parse(from) && ts <= Date.parse(to);
