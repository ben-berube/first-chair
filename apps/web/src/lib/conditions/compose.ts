import type { Resort } from "@firstchair/resorts";
import type { PointName } from "@firstchair/weather";
import { createSnowModel, type SnowModel } from "@firstchair/weather/snow";
import { compassPoint, createWindModel, type WindModel } from "@firstchair/weather/wind";

import type { ResortStatusResponse } from "@/lib/status/read";
import type { ActiveAlert, ResortWeatherResponse, WeatherHour } from "@/lib/weather/read";

import type {
  AlertKind,
  Conditions,
  ConditionsAlert,
  ElevationConditions,
  Reading,
  ReportStatus,
  SnowfallDay,
  SnowTotal,
} from "./schema";
import { findNextStorm } from "./storm";
import { defaultUnitSystem } from "./units";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Model numbers are read at the summit, like the snow timeline's readout. */
export const MODEL_POINT: PointName = "summit";
/** Seven 24-hour windows back from now and three forward, matching the timeline's 168 and 72 hours. */
export const PAST_DAYS = 7;
export const FORECAST_DAYS = 3;

export const CONDITIONS_UNITS = {
  snow: "cm",
  depth: "cm",
  temperature: "C",
  speed: "km/h",
  elevation: "m",
} as const;

export type ConditionsInput = {
  resort: Resort;
  /** The status API's answer, or null when it is loading or failed. */
  status: Pick<ResortStatusResponse, "coverage" | "snow" | "stale"> | null;
  weather: ResortWeatherResponse | null;
  /** Prebuilt from `weather`, as the client already has them; built here when absent. */
  models?: { snow: SnowModel | null; wind: WindModel | null };
  /** The moment described, epoch milliseconds. */
  at: number;
  /** The present, epoch milliseconds. Report numbers only describe a moment near it. */
  now: number;
};

const iso = (ms: number) => new Date(ms).toISOString();

export const isNearNow = (at: number, now: number) => Math.abs(at - now) < HOUR_MS / 2;

const avalanche = /avalanche/i;
const winter = /winter|blizzard|snow|ice storm|freezing (rain|drizzle)|lake effect/i;
const wind = /\bwind\b/i;
const windChill = /wind chill/i;

/** Winter storm, wind, and avalanche alerts are the ones a skier needs; floods, heat, and fire weather are not. */
export function alertKind(event: string): AlertKind | null {
  if (avalanche.test(event)) return "avalanche";
  if (winter.test(event)) return "winter";
  if (wind.test(event) && !windChill.test(event)) return "wind";
  return null;
}

/** The office's page on weather.gov, or the resort's point forecast, which names the office and lists its hazards. */
export function officeUrl(office: string | null, resort: Pick<Resort, "center">): string {
  if (office) return `https://www.weather.gov/${office.toLowerCase()}/`;
  const [lng, lat] = resort.center;
  return `https://forecast.weather.gov/MapClick.php?lat=${lat}&lon=${lng}`;
}

/**
 * Alerts that bear on `at`. The stored alerts are the ones active now, so near the present all of them do; a later
 * moment keeps those that haven't ended by then, and an earlier one only those already under way by then.
 */
function alertsAt(
  alerts: readonly ActiveAlert[],
  resort: Resort,
  at: number,
  now: number,
): ConditionsAlert[] {
  const ms = (s: string | null) => (s ? Date.parse(s) : null);
  return alerts.flatMap((a): ConditionsAlert[] => {
    const kind = alertKind(a.event);
    if (!kind) return [];
    const start = ms(a.onsetAt) ?? ms(a.sentAt);
    const end = ms(a.endsAt) ?? ms(a.expiresAt);
    if (!isNearNow(at, now)) {
      if (end !== null && end <= at) return [];
      if (at < now && (start === null || start > at)) return [];
    }
    return [
      {
        id: a.id,
        event: a.event,
        kind,
        headline: a.headline,
        severity: a.severity,
        onsetAt: a.onsetAt,
        endsAt: a.endsAt ?? a.expiresAt,
        senderName: a.senderName,
        officeUrl: officeUrl(a.office, resort),
        source: "nws",
      },
    ];
  });
}

/** The hour nearest `t`, if one is within an hour of it. */
function hourNear(hours: readonly WeatherHour[], t: number): WeatherHour | null {
  let best: WeatherHour | null = null;
  let bestGap = HOUR_MS;
  for (const hour of hours) {
    const gap = Math.abs(Date.parse(hour.ts) - t);
    if (gap <= bestGap) {
      best = hour;
      bestGap = gap;
    }
  }
  return best;
}

/** Whether the hours cover `[from, to]`. Each hour's snowfall is for the hour before its `ts`. */
function covers(hours: readonly WeatherHour[], from: number, to: number): boolean {
  const first = hours[0];
  const last = hours.at(-1);
  if (!first || !last) return false;
  return Date.parse(first.ts) - HOUR_MS <= from && Date.parse(last.ts) >= to;
}

const localDates = new Map<string, Intl.DateTimeFormat>();

/** `YYYY-MM-DD` in the resort's time zone, the way SNOTEL dates its daily values. */
function localDate(ms: number, timeZone: string): string {
  let f = localDates.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    localDates.set(timeZone, f);
  }
  return f.format(ms);
}

function reportStatus(input: ConditionsInput): ReportStatus {
  const { status, at, now } = input;
  if (!status) return "unavailable";
  if (status.coverage === "none") return "no-adapter";
  if (!status.snow) return "no-report";
  return isNearNow(at, now) ? "reported" : "not-at-moment";
}

/**
 * Everything the Conditions panel shows, at `at`: the resort's snow report when it describes that moment, the model's
 * snowfall, temperature, and wind at base and summit, the nearest SNOTEL depth, the next storm, NWS alerts, and daily
 * snowfall on the timeline's axis. The API calls it for now; the panel calls it for the timeline moment.
 */
export function composeConditions(input: ConditionsInput): Conditions {
  const { resort, status, weather, at, now } = input;
  const points = weather?.points ?? [];
  const pointInputs = points.map((p) => ({
    point: p.point,
    elevationM: p.elevationM,
    hours: p.hourly,
  }));
  const snowModel = input.models?.snow ?? (weather ? createSnowModel(pointInputs) : null);
  const windModel = input.models?.wind ?? (weather ? createWindModel(pointInputs) : null);
  const modelHours = points.find((p) => p.point === MODEL_POINT)?.hourly ?? [];

  const report = reportStatus(input);
  const snow = report === "reported" ? (status?.snow ?? null) : null;
  const fromReport = (value: number | undefined): Reading | null =>
    snow && value !== undefined
      ? { value, source: "resort-report", at: snow.observedAt, estimate: false }
      : null;

  const modelSnow = (hours: number): Reading | null => {
    const from = at - hours * HOUR_MS;
    if (!snowModel || !covers(modelHours, from, at)) return null;
    return {
      value: Math.round(snowModel.snowfallBetween(MODEL_POINT, from, at) * 10) / 10,
      source: "open-meteo",
      at: iso(at),
      estimate: true,
      point: MODEL_POINT,
    };
  };
  const total = (reported: number | undefined, hours: number): SnowTotal => ({
    report: fromReport(reported),
    model: modelSnow(hours),
  });

  const day = localDate(at, resort.timezone);
  let snotel: Reading | null = null;
  for (const station of weather?.snotel ?? []) {
    const observed = station.observations.filter(
      (o) => o.snowDepthCm !== null && o.date <= day,
    );
    const latest = observed.at(-1);
    if (latest?.snowDepthCm != null) {
      snotel = {
        value: latest.snowDepthCm,
        source: "snotel",
        at: latest.date,
        estimate: false,
        stationId: station.stationId,
      };
      break;
    }
  }

  const elevations = points
    .filter((p): p is typeof p & { point: "base" | "summit" } => p.point !== "mid")
    .map((p): ElevationConditions => {
      const hour = hourNear(p.hourly, at);
      const sample = windModel?.at(p.point, at) ?? null;
      return {
        point: p.point,
        elevation: p.elevationM,
        temperature:
          hour?.temperatureC != null
            ? {
                value: hour.temperatureC,
                source: "open-meteo",
                at: hour.ts,
                estimate: true,
                point: p.point,
              }
            : null,
        wind:
          hour && sample
            ? {
                speed: Math.round(sample.speedKmh * 10) / 10,
                gust: Math.round(sample.gustKmh * 10) / 10,
                fromDeg: Math.round(sample.fromDeg),
                compass: compassPoint(sample.fromDeg),
                source: "open-meteo",
                at: iso(at),
                estimate: true,
              }
            : null,
      };
    });

  const freezingHour = hourNear(modelHours, at);
  const freezingLevel: Reading | null =
    freezingHour?.freezingLevelM != null
      ? {
          value: freezingHour.freezingLevelM,
          source: "open-meteo",
          at: freezingHour.ts,
          estimate: true,
          point: MODEL_POINT,
        }
      : null;

  const days: SnowfallDay[] = [];
  const lastTs = modelHours.length ? Date.parse(modelHours.at(-1)!.ts) : null;
  if (snowModel && lastTs !== null) {
    for (let k = -PAST_DAYS; k < FORECAST_DAYS; k++) {
      const from = now + k * DAY_MS;
      const to = Math.min(now + (k + 1) * DAY_MS, lastTs);
      if (to <= from) continue;
      days.push({
        from: iso(from),
        to: iso(to),
        snowfall: Math.round(snowModel.snowfallBetween(MODEL_POINT, from, to) * 10) / 10,
        forecast: k >= 0,
      });
    }
  }

  return {
    resortSlug: resort.slug,
    at: iso(at),
    now: iso(now),
    isNow: isNearNow(at, now),
    units: CONDITIONS_UNITS,
    defaultUnitSystem: defaultUnitSystem(resort.country),
    report: {
      status: report,
      observedAt: status?.coverage === "none" ? null : (status?.snow?.observedAt ?? null),
      stale: status?.stale ?? false,
      url: resort.snowReportUrl ?? null,
    },
    newSnow: {
      h24: total(snow?.new24h, 24),
      h48: total(snow?.new48h, 48),
      d7: total(snow?.new7d, 168),
    },
    baseDepth: { report: fromReport(snow?.baseDepth), snotel },
    seasonTotal: fromReport(snow?.seasonTotal),
    surface:
      snow?.surface !== undefined && snow
        ? { value: snow.surface, source: "resort-report", at: snow.observedAt }
        : null,
    elevations,
    freezingLevel,
    nextStorm: findNextStorm(modelHours, at, MODEL_POINT),
    alerts: {
      supported: resort.country === "US",
      items: resort.country === "US" ? alertsAt(weather?.alerts ?? [], resort, at, now) : [],
    },
    snowfall: { point: MODEL_POINT, source: "open-meteo", days },
  };
}
