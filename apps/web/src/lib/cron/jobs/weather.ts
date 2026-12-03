import { errorMessage } from "@firstchair/adapters";
import {
  replaceWeatherAlerts,
  upsertNwsHourly,
  upsertWeatherHourly,
  type Database,
} from "@firstchair/db";
import { RESORTS, type NwsGrid, type Resort } from "@firstchair/resorts";
import {
  createWeatherHttp,
  fetchNwsAlerts,
  fetchNwsHourly,
  fetchResortForecasts,
  NWS_SOURCE,
  OPEN_METEO_SOURCE,
  resolveNwsGrid,
  weatherPointsFor,
  type WeatherHttp,
} from "@firstchair/weather";

import { nwsHourlyRows, weatherAlertRows, weatherHourlyRows } from "@/lib/weather/rows";
import { recordSourceRun, summarizeFailures, type SourceRun } from "@/lib/weather/source-run";
import type { CronJob } from "../types";

export type WeatherJobOptions = {
  /** Defaults to every resort in the registry. */
  resorts?: readonly Resort[];
  http?: WeatherHttp;
  now?: () => Date;
  /** NWS grids looked up at run time for resorts without `nws` in the registry. */
  gridCache?: Map<string, NwsGrid>;
  /** Resorts fetched from NWS at once. */
  nwsConcurrency?: number;
};

/** Lives as long as the warm function instance; `pnpm --filter @firstchair/weather nws:resolve` makes it unnecessary. */
const defaultGridCache = new Map<string, NwsGrid>();

async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

type ResortOutcome = { slug: string; error: string | null };

async function runOpenMeteo(
  db: Database | null,
  resorts: readonly Resort[],
  http: WeatherHttp,
  now: () => Date,
): Promise<SourceRun> {
  const startedAt = now();
  const forecasts = await fetchResortForecasts(
    http,
    resorts.map((r) => ({ slug: r.slug, points: weatherPointsFor(r) })),
  );
  const fetchedAt = now();
  let rows = 0;
  let points = 0;
  const outcomes: ResortOutcome[] = [];
  for (const forecast of forecasts) {
    if (!forecast.ok) {
      outcomes.push({ slug: forecast.slug, error: forecast.error });
      continue;
    }
    const batch = weatherHourlyRows(forecast.slug, forecast.series, fetchedAt);
    try {
      if (db) await upsertWeatherHourly(db, batch);
      rows += batch.length;
      points += forecast.series.length;
      outcomes.push({ slug: forecast.slug, error: null });
    } catch (err) {
      outcomes.push({ slug: forecast.slug, error: `write failed: ${errorMessage(err)}` });
    }
  }
  const { failed, error } = summarizeFailures(outcomes);
  return {
    adapter: OPEN_METEO_SOURCE,
    startedAt,
    finishedAt: now(),
    ok: failed === 0,
    error,
    counts: { resorts: resorts.length, ok: resorts.length - failed, failed, points, rows },
  };
}

async function runNws(
  db: Database | null,
  resorts: readonly Resort[],
  http: WeatherHttp,
  now: () => Date,
  gridCache: Map<string, NwsGrid>,
  concurrency: number,
): Promise<SourceRun> {
  const startedAt = now();
  let alerts = 0;
  let hours = 0;
  let gridsResolved = 0;

  const outcomes = await mapLimit(resorts, concurrency, async (resort): Promise<ResortOutcome> => {
    let grid = resort.nws ?? gridCache.get(resort.slug);
    if (!grid) {
      try {
        const [lng, lat] = resort.center;
        grid = await resolveNwsGrid(http, lat, lng);
        gridCache.set(resort.slug, grid);
        gridsResolved++;
      } catch (err) {
        return { slug: resort.slug, error: `grid lookup failed: ${errorMessage(err)}` };
      }
    }
    const [alertResult, hourlyResult] = await Promise.allSettled([
      fetchNwsAlerts(http, grid),
      fetchNwsHourly(http, grid),
    ]);
    const fetchedAt = now();
    const errors: string[] = [];
    try {
      if (alertResult.status === "fulfilled") {
        const rows = weatherAlertRows(resort.slug, alertResult.value, fetchedAt);
        if (db) await replaceWeatherAlerts(db, resort.slug, rows);
        alerts += rows.length;
      } else {
        errors.push(`alerts: ${errorMessage(alertResult.reason)}`);
      }
      if (hourlyResult.status === "fulfilled") {
        const rows = nwsHourlyRows(resort.slug, hourlyResult.value, fetchedAt);
        if (db) await upsertNwsHourly(db, rows);
        hours += rows.length;
      } else {
        errors.push(`hourly: ${errorMessage(hourlyResult.reason)}`);
      }
    } catch (err) {
      errors.push(`write failed: ${errorMessage(err)}`);
    }
    return { slug: resort.slug, error: errors.length ? errors.join("; ") : null };
  });

  const { failed, error } = summarizeFailures(outcomes);
  return {
    adapter: NWS_SOURCE,
    startedAt,
    finishedAt: now(),
    ok: failed === 0,
    error,
    counts: {
      resorts: resorts.length,
      ok: resorts.length - failed,
      failed,
      alerts,
      hours,
      gridsResolved,
    },
  };
}

/**
 * Hourly: Open-Meteo for every resort's base, mid, and summit (168 hours back, 72 forward), and NWS
 * alerts plus the hourly forecast for US resorts. Each source gets its own `adapter_run` row; one
 * resort failing never stops the others. The job itself fails only when nothing at all came back,
 * which is what a blocked network or an upstream outage looks like.
 */
export function createWeatherJob(options: WeatherJobOptions = {}): CronJob {
  return async ({ db, job }) => {
    const resorts = options.resorts ?? RESORTS;
    const http = options.http ?? createWeatherHttp({ contact: process.env.WEATHER_CONTACT });
    const now = options.now ?? (() => new Date());
    const usResorts = resorts.filter((r) => r.country === "US");

    const [openMeteo, nws] = await Promise.all([
      runOpenMeteo(db, resorts, http, now),
      runNws(
        db,
        usResorts,
        http,
        now,
        options.gridCache ?? defaultGridCache,
        options.nwsConcurrency ?? 4,
      ),
    ]);
    await Promise.all([openMeteo, nws].map((run) => recordSourceRun(db, job, run)));

    const counts = {
      resorts: resorts.length,
      openMeteoRows: openMeteo.counts.rows ?? 0,
      openMeteoFailed: openMeteo.counts.failed ?? 0,
      nwsResorts: usResorts.length,
      nwsAlerts: nws.counts.alerts ?? 0,
      nwsHours: nws.counts.hours ?? 0,
      nwsFailed: nws.counts.failed ?? 0,
    };
    const nothing =
      counts.openMeteoFailed === resorts.length &&
      counts.nwsFailed === usResorts.length &&
      resorts.length > 0;
    if (nothing) {
      throw new Error(`every weather request failed: ${openMeteo.error ?? nws.error}`);
    }
    return { counts };
  };
}

/** Hourly Open-Meteo and NWS refresh into `weather_hourly`, `nws_hourly`, and `weather_alert`. */
export const weather = createWeatherJob();
