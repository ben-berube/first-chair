import { z } from "zod";

import type { WeatherHttp } from "./http.ts";
import type { PointName, WeatherPointSpec } from "./points.ts";

export const OPEN_METEO_FORECAST_URL = "https://api.open-meteo.com/v1/forecast";
export const OPEN_METEO_ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive";
export const OPEN_METEO_SOURCE = "open-meteo";

export const HOURLY_VARIABLES = [
  "snowfall",
  "snow_depth",
  "temperature_2m",
  "wind_speed_10m",
  "wind_gusts_10m",
  "wind_direction_10m",
  "precipitation",
  "weather_code",
  "cloud_cover",
  "freezing_level_height",
] as const;

/** The reanalysis archive has no freezing level; it comes back null for archive rows. */
export const ARCHIVE_VARIABLES = HOURLY_VARIABLES.filter((v) => v !== "freezing_level_height");

export type HourlyVariable = (typeof HOURLY_VARIABLES)[number];

/** The timeline window: 168 hours back and 72 forward from the current hour, 240 rows per point. */
export const PAST_HOURS = 168;
export const FORECAST_HOURS = 72;

/**
 * Points per request. Open-Meteo takes comma-separated coordinates and answers with one result per
 * location, so a batch of ten resorts costs one request instead of thirty.
 */
export const MAX_POINTS_PER_REQUEST = 30;

/** One hour at one point. Open-Meteo's defaults: °C, km/h, mm, cm of snowfall, meters for depth and freezing level. */
export type HourlyWeather = {
  ts: Date;
  /** Elevation Open-Meteo used, which is the one we asked for. */
  elevationM: number | null;
  temperatureC: number | null;
  snowfallCm: number | null;
  snowDepthCm: number | null;
  precipitationMm: number | null;
  windSpeedKmh: number | null;
  windGustsKmh: number | null;
  windDirectionDeg: number | null;
  weatherCode: number | null;
  cloudCoverPct: number | null;
  freezingLevelM: number | null;
};

export type PointSeries = { point: PointName; elevationM: number; hours: HourlyWeather[] };

const nullableNumbers = z.array(z.number().nullable());

const LocationSchema = z.object({
  latitude: z.number(),
  longitude: z.number(),
  elevation: z.number().nullish(),
  hourly: z
    .object({ time: z.array(z.number()) })
    .catchall(nullableNumbers)
    .optional(),
});

const ResponseSchema = z.union([z.array(LocationSchema), LocationSchema]);

type Location = z.infer<typeof LocationSchema>;

function coordinateParams(points: readonly WeatherPointSpec[]) {
  return {
    latitude: points.map((p) => p.lat).join(","),
    longitude: points.map((p) => p.lng).join(","),
    elevation: points.map((p) => p.elevationM).join(","),
  };
}

export function forecastUrl(points: readonly WeatherPointSpec[]): string {
  const params = new URLSearchParams({
    ...coordinateParams(points),
    hourly: HOURLY_VARIABLES.join(","),
    past_hours: String(PAST_HOURS),
    forecast_hours: String(FORECAST_HOURS),
    timeformat: "unixtime",
    timezone: "GMT",
  });
  return `${OPEN_METEO_FORECAST_URL}?${params}`;
}

/** `start` and `end` are UTC calendar dates, `YYYY-MM-DD`, both inclusive. */
export function archiveUrl(
  points: readonly WeatherPointSpec[],
  start: string,
  end: string,
): string {
  const params = new URLSearchParams({
    ...coordinateParams(points),
    hourly: ARCHIVE_VARIABLES.join(","),
    start_date: start,
    end_date: end,
    timeformat: "unixtime",
    timezone: "GMT",
  });
  return `${OPEN_METEO_ARCHIVE_URL}?${params}`;
}

function toHours(location: Location): HourlyWeather[] {
  const hourly = location.hourly;
  if (!hourly) return [];
  const column = (name: HourlyVariable) => hourly[name] as (number | null)[] | undefined;
  const at = (name: HourlyVariable, i: number) => column(name)?.[i] ?? null;
  const elevationM = location.elevation ?? null;
  return hourly.time.map((seconds, i) => {
    const depthM = at("snow_depth", i);
    return {
      ts: new Date(seconds * 1000),
      elevationM,
      temperatureC: at("temperature_2m", i),
      snowfallCm: at("snowfall", i),
      snowDepthCm: depthM === null ? null : Math.round(depthM * 1000) / 10,
      precipitationMm: at("precipitation", i),
      windSpeedKmh: at("wind_speed_10m", i),
      windGustsKmh: at("wind_gusts_10m", i),
      windDirectionDeg: at("wind_direction_10m", i),
      weatherCode: at("weather_code", i),
      cloudCoverPct: at("cloud_cover", i),
      freezingLevelM: at("freezing_level_height", i),
    };
  });
}

/**
 * Parses a forecast or archive response for `points`, in request order. Open-Meteo returns a bare
 * object for one location and an array for several.
 */
export function parseOpenMeteo(body: unknown, points: readonly WeatherPointSpec[]): PointSeries[] {
  const parsed = ResponseSchema.parse(body);
  const locations = Array.isArray(parsed) ? parsed : [parsed];
  if (locations.length !== points.length) {
    throw new Error(
      `Open-Meteo returned ${locations.length} locations for ${points.length} points`,
    );
  }
  return points.map((p, i) => ({
    point: p.point,
    elevationM: p.elevationM,
    hours: toHours(locations[i]!),
  }));
}

export function fetchOpenMeteoForecast(
  http: WeatherHttp,
  points: readonly WeatherPointSpec[],
): Promise<PointSeries[]> {
  return fetchBatched(http, points, forecastUrl);
}

/** Reanalysis history for backfills older than the forecast API's past window. Lags about five days. */
export function fetchOpenMeteoArchive(
  http: WeatherHttp,
  points: readonly WeatherPointSpec[],
  start: string,
  end: string,
): Promise<PointSeries[]> {
  return fetchBatched(http, points, (batch) => archiveUrl(batch, start, end));
}

export type ResortForecast =
  { slug: string; ok: true; series: PointSeries[] } | { slug: string; ok: false; error: string };

/**
 * Forecast plus the past week for every resort's base, mid, and summit, packing whole resorts into
 * each request up to `MAX_POINTS_PER_REQUEST`. Requests run one after another to stay inside
 * Open-Meteo's fair use. A failed request fails only the resorts in it.
 */
export async function fetchResortForecasts(
  http: WeatherHttp,
  resorts: readonly { slug: string; points: readonly WeatherPointSpec[] }[],
): Promise<ResortForecast[]> {
  const batches: (typeof resorts)[number][][] = [];
  let current: (typeof resorts)[number][] = [];
  let size = 0;
  for (const resort of resorts) {
    if (current.length && size + resort.points.length > MAX_POINTS_PER_REQUEST) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(resort);
    size += resort.points.length;
  }
  if (current.length) batches.push(current);

  const out: ResortForecast[] = [];
  for (const batch of batches) {
    const points = batch.flatMap((r) => r.points);
    try {
      const series = parseOpenMeteo(await http.getJson(forecastUrl(points)), points);
      let offset = 0;
      for (const resort of batch) {
        out.push({
          slug: resort.slug,
          ok: true,
          series: series.slice(offset, offset + resort.points.length),
        });
        offset += resort.points.length;
      }
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      for (const resort of batch) out.push({ slug: resort.slug, ok: false, error });
    }
  }
  return out;
}

async function fetchBatched(
  http: WeatherHttp,
  points: readonly WeatherPointSpec[],
  url: (batch: readonly WeatherPointSpec[]) => string,
): Promise<PointSeries[]> {
  const out: PointSeries[] = [];
  for (let i = 0; i < points.length; i += MAX_POINTS_PER_REQUEST) {
    const batch = points.slice(i, i + MAX_POINTS_PER_REQUEST);
    out.push(...parseOpenMeteo(await http.getJson(url(batch)), batch));
  }
  return out;
}
