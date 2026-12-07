import { createSnowModel, interpolateByElevation } from "@firstchair/weather/snow";
import { bandFor, createWindModel, fromDegOf, windVector } from "@firstchair/weather/wind";

import type { PointName, WeatherHourInput, WeatherPointInput } from "./types.ts";

const HOUR_MS = 60 * 60 * 1000;

const toMs = (t: Date | number | string) =>
  typeof t === "number" ? t : typeof t === "string" ? Date.parse(t) : t.getTime();

export type WindAt = { speedKmh: number; gustKmh: number; fromDeg: number };

/** Weather at any elevation and time, from the hourly series at a resort's base, mid, and summit. */
export type Conditions = {
  /** Whether any weather came in at all. Without it every weather term is zero. */
  readonly known: boolean;
  /** Snow that fell in the `hours` before `t`, cm, interpolated by elevation. */
  snowfall(elevationM: number, t: number, hours: number): number;
  temperatureC(elevationM: number, t: number): number | null;
  /** Wind at the band nearest `elevationM`. */
  wind(elevationM: number, t: number): WindAt | null;
  /** Mean wind over the `hours` before `t` at the band nearest `elevationM`: speed, and the mean direction. */
  meanWind(
    elevationM: number,
    t: number,
    hours: number,
  ): { speedKmh: number; fromDeg: number } | null;
  cloudCoverPct(elevationM: number, t: number): number | null;
  weatherCode(elevationM: number, t: number): number | null;
};

type Row = { ts: number; hour: WeatherHourInput };

/** The hour containing `t`, or the nearest one we have. */
function hourAt(rows: readonly Row[], t: number): WeatherHourInput | null {
  if (rows.length === 0) return null;
  let lo = 0;
  let hi = rows.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1;
    if (rows[mid]!.ts <= t) lo = mid;
    else hi = mid - 1;
  }
  const at = rows[lo]!;
  const next = rows[lo + 1];
  if (at.ts > t) return at.hour;
  return next && next.ts - t < t - at.ts ? next.hour : at.hour;
}

export function createConditions(points: readonly WeatherPointInput[]): Conditions {
  const snow = createSnowModel(
    points.map((p) => ({
      point: p.point,
      elevationM: p.elevationM,
      hours: p.hours.map((h) => ({ ts: h.ts, snowfallCm: h.snowfallCm })),
    })),
  );
  const wind = createWindModel(
    points.map((p) => ({
      point: p.point,
      elevationM: p.elevationM,
      hours: p.hours.map((h) => ({
        ts: h.ts,
        windSpeedKmh: h.windSpeedKmh,
        windGustsKmh: h.windGustsKmh,
        windDirectionDeg: h.windDirectionDeg,
      })),
    })),
  );
  const series = [...points]
    .sort((a, b) => a.elevationM - b.elevationM)
    .map((p) => ({
      point: p.point,
      elevationM: p.elevationM,
      rows: p.hours
        .map((hour) => ({ ts: toMs(hour.ts), hour }))
        .filter((r) => Number.isFinite(r.ts))
        .sort((a, b) => a.ts - b.ts),
    }))
    .filter((p) => p.rows.length > 0);

  const byElevation = (
    elevationM: number,
    t: number,
    pick: (h: WeatherHourInput) => number | null,
  ): number | null => {
    const stops = series.flatMap((p) => {
      const h = hourAt(p.rows, t);
      const v = h ? pick(h) : null;
      return v === null || v === undefined ? [] : [{ elevationM: p.elevationM, depthCm: v }];
    });
    return stops.length ? interpolateByElevation(stops, elevationM) : null;
  };

  const nearest = (elevationM: number, t: number, pick: (h: WeatherHourInput) => number | null) => {
    const band = bandFor(elevationM, series);
    const h = band ? hourAt(band.rows, t) : null;
    return h ? pick(h) : null;
  };

  const windBand = (elevationM: number): PointName | null =>
    bandFor(elevationM, wind.points)?.point ?? null;

  return {
    known: series.length > 0,
    snowfall(elevationM, t, hours) {
      const stops = snow.points.map((p) => ({
        elevationM: p.elevationM,
        depthCm: snow.snowfallBetween(p.point, t - hours * HOUR_MS, t),
      }));
      return interpolateByElevation(stops, elevationM);
    },
    temperatureC: (elevationM, t) => byElevation(elevationM, t, (h) => h.temperatureC),
    wind(elevationM, t) {
      const point = windBand(elevationM);
      return point ? wind.at(point, t) : null;
    },
    meanWind(elevationM, t, hours) {
      const point = windBand(elevationM);
      if (!point) return null;
      let east = 0;
      let north = 0;
      let speed = 0;
      let n = 0;
      for (let k = 0; k <= hours; k++) {
        const s = wind.at(point, t - k * HOUR_MS);
        if (!s) continue;
        const v = windVector(s.speedKmh, s.fromDeg);
        east += v.east;
        north += v.north;
        speed += s.speedKmh;
        n++;
      }
      if (n === 0) return null;
      return { speedKmh: speed / n, fromDeg: fromDegOf(east, north) };
    },
    cloudCoverPct: (elevationM, t) => nearest(elevationM, t, (h) => h.cloudCoverPct),
    weatherCode: (elevationM, t) => nearest(elevationM, t, (h) => h.weatherCode),
  };
}
