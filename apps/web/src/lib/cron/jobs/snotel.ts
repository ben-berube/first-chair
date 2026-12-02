import { errorMessage } from "@firstchair/adapters";
import { upsertSnotelDaily } from "@firstchair/db";
import { RESORTS, type Resort } from "@firstchair/resorts";
import {
  createWeatherHttp,
  fetchSnotelDaily,
  SNOTEL_HISTORY_DAYS,
  SNOTEL_SOURCE,
  type WeatherHttp,
} from "@firstchair/weather";

import { snotelRows } from "@/lib/weather/rows";
import { recordSourceRun, summarizeFailures } from "@/lib/weather/source-run";
import type { CronJob } from "../types";

export type SnotelJobOptions = {
  /** Defaults to every resort in the registry; only their `snotelStationIds` are fetched. */
  resorts?: readonly Resort[];
  http?: WeatherHttp;
  now?: () => Date;
  /** Stations per AWDB request. */
  batchSize?: number;
};

const DAY_MS = 24 * 60 * 60 * 1000;
const isoDate = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Daily: the last 30 days of snow depth, SWE, precipitation, and temperature for every SNOTEL
 * station mapped in the registry, upserted into `snotel_daily`. A station that returns no days is
 * reported by name, since that is usually a wrong triplet in the registry.
 */
export function createSnotelJob(options: SnotelJobOptions = {}): CronJob {
  return async ({ db, job }) => {
    const resorts = options.resorts ?? RESORTS;
    const http = options.http ?? createWeatherHttp({ contact: process.env.WEATHER_CONTACT });
    const now = options.now ?? (() => new Date());
    const batchSize = options.batchSize ?? 25;
    const stations = [...new Set(resorts.flatMap((r) => r.snotelStationIds ?? []))].sort();

    const startedAt = now();
    const end = isoDate(startedAt);
    const begin = isoDate(new Date(startedAt.getTime() - SNOTEL_HISTORY_DAYS * DAY_MS));
    const outcomes: { slug: string; error: string | null }[] = [];
    let rows = 0;

    for (let i = 0; i < stations.length; i += batchSize) {
      const batch = stations.slice(i, i + batchSize);
      try {
        const days = await fetchSnotelDaily(http, batch, begin, end);
        const fresh = snotelRows(days, now());
        if (db) await upsertSnotelDaily(db, fresh);
        rows += fresh.length;
        const seen = new Set(days.map((d) => d.stationId));
        for (const id of batch) {
          outcomes.push({ slug: id, error: seen.has(id) ? null : "no data returned" });
        }
      } catch (err) {
        for (const id of batch) outcomes.push({ slug: id, error: errorMessage(err) });
      }
    }

    const { failed, error } = summarizeFailures(outcomes);
    await recordSourceRun(db, job, {
      adapter: SNOTEL_SOURCE,
      startedAt,
      finishedAt: now(),
      ok: failed === 0,
      error,
      counts: { stations: stations.length, ok: stations.length - failed, failed, rows },
    });
    if (stations.length > 0 && failed === stations.length) {
      throw new Error(`every SNOTEL station failed: ${error}`);
    }
    return { counts: { stations: stations.length, failed, rows } };
  };
}

/** Daily SNOTEL observations into `snotel_daily`. */
export const snotel = createSnotelJob();
