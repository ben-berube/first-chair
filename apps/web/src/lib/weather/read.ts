import {
  activeWeatherAlerts,
  nwsHourlySeries,
  snotelObservations,
  weatherSeries,
  type Database,
  type NwsHourly,
  type SnotelDaily,
  type WeatherAlert,
  type WeatherHourly,
} from "@firstchair/db";
import type { Resort } from "@firstchair/resorts";
import {
  FORECAST_HOURS,
  NWS_SOURCE,
  OPEN_METEO_SOURCE,
  PAST_HOURS,
  SNOTEL_HISTORY_DAYS,
  SNOTEL_SOURCE,
  weatherPointsFor,
  type PointName,
} from "@firstchair/weather";

/** The weather job runs hourly, so the CDN can hold an answer for five minutes. */
export const WEATHER_CACHE_CONTROL = "public, max-age=0, s-maxage=300";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Model values for one hour at one point. Every number in it comes from `source`. */
export type WeatherHour = {
  ts: string;
  isForecast: boolean;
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
  source: typeof OPEN_METEO_SOURCE;
};

export type WeatherPoint = {
  point: PointName;
  lngLat: [number, number];
  elevationM: number;
  /** Where the position and elevation come from: the resort registry, or derived halfway between base and summit. */
  source: "registry" | "derived";
  /** The hour containing `now`, or the newest earlier hour we have. */
  current: WeatherHour | null;
  /** Oldest first, across the timeline window. */
  hourly: WeatherHour[];
};

export type SnotelObservation = {
  date: string;
  snowDepthCm: number | null;
  sweMm: number | null;
  precipAccumMm: number | null;
  tempMinC: number | null;
  tempMaxC: number | null;
  tempAvgC: number | null;
  source: typeof SNOTEL_SOURCE;
};

export type SnotelStationReading = {
  stationId: string;
  /** Newest day with a snow depth or SWE value. */
  latest: SnotelObservation | null;
  /** Oldest first, the last 30 days. */
  observations: SnotelObservation[];
};

export type NwsForecastHour = {
  ts: string;
  temperatureC: number | null;
  windSpeedKmh: number | null;
  windDirection: string | null;
  precipProbabilityPct: number | null;
  relativeHumidityPct: number | null;
  shortForecast: string | null;
  isDaytime: boolean | null;
  source: typeof NWS_SOURCE;
};

export type ActiveAlert = {
  id: string;
  event: string;
  headline: string | null;
  severity: string | null;
  urgency: string | null;
  certainty: string | null;
  areaDesc: string | null;
  description: string | null;
  instruction: string | null;
  url: string | null;
  /** The issuing office by name, e.g. `NWS Boulder CO`. */
  senderName: string | null;
  /** The issuing forecast office's id, e.g. `BOU`. */
  office: string | null;
  sentAt: string | null;
  onsetAt: string | null;
  expiresAt: string | null;
  endsAt: string | null;
  source: typeof NWS_SOURCE;
};

/** `GET /api/resorts/[slug]/weather`. Every resort answers with this shape; lists are empty until the jobs have run. */
export type ResortWeatherResponse = {
  resortSlug: string;
  /** 168 hours back and 72 forward from the current hour, both ends inclusive: 240 hours. */
  window: { from: string; to: string };
  points: WeatherPoint[];
  snotel: SnotelStationReading[];
  /** NWS hourly forecast for the resort's grid cell from the current hour on. US resorts only. */
  nwsForecast: NwsForecastHour[];
  /** Active NWS alerts for the resort's forecast zone and county. US resorts only. */
  alerts: ActiveAlert[];
  /** Newest Open-Meteo fetch for this resort. Null before the first run. */
  fetchedAt: string | null;
};

const iso = (d: Date | null) => d?.toISOString() ?? null;

function hourFromRow(row: WeatherHourly): WeatherHour {
  return {
    ts: row.ts.toISOString(),
    isForecast: row.isForecast,
    temperatureC: row.temperatureC,
    snowfallCm: row.snowfallCm,
    snowDepthCm: row.snowDepthCm,
    precipitationMm: row.precipitationMm,
    windSpeedKmh: row.windSpeedKmh,
    windGustsKmh: row.windGustsKmh,
    windDirectionDeg: row.windDirectionDeg,
    weatherCode: row.weatherCode,
    cloudCoverPct: row.cloudCoverPct,
    freezingLevelM: row.freezingLevelM,
    source: OPEN_METEO_SOURCE,
  };
}

function observationFromRow(row: SnotelDaily): SnotelObservation {
  return {
    date: row.date,
    snowDepthCm: row.snowDepthCm,
    sweMm: row.sweMm,
    precipAccumMm: row.precipAccumMm,
    tempMinC: row.tempMinC,
    tempMaxC: row.tempMaxC,
    tempAvgC: row.tempAvgC,
    source: SNOTEL_SOURCE,
  };
}

function nwsHourFromRow(row: NwsHourly): NwsForecastHour {
  return {
    ts: row.ts.toISOString(),
    temperatureC: row.temperatureC,
    windSpeedKmh: row.windSpeedKmh,
    windDirection: row.windDirection,
    precipProbabilityPct: row.precipProbabilityPct,
    relativeHumidityPct: row.relativeHumidityPct,
    shortForecast: row.shortForecast,
    isDaytime: row.isDaytime,
    source: NWS_SOURCE,
  };
}

function alertFromRow(row: WeatherAlert): ActiveAlert {
  return {
    id: row.alertId,
    event: row.event,
    headline: row.headline,
    severity: row.severity,
    urgency: row.urgency,
    certainty: row.certainty,
    areaDesc: row.areaDesc,
    description: row.description,
    instruction: row.instruction,
    url: row.url,
    senderName: row.senderName,
    office: row.office,
    sentAt: iso(row.sentAt),
    onsetAt: iso(row.onsetAt),
    expiresAt: iso(row.expiresAt),
    endsAt: iso(row.endsAt),
    source: NWS_SOURCE,
  };
}

export function timelineWindow(now: Date): { from: Date; current: Date; to: Date } {
  const current = new Date(Math.floor(now.getTime() / HOUR_MS) * HOUR_MS);
  return {
    from: new Date(current.getTime() - PAST_HOURS * HOUR_MS),
    current,
    to: new Date(current.getTime() + (FORECAST_HOURS - 1) * HOUR_MS),
  };
}

export async function getResortWeather(input: {
  resort: Resort;
  db: Database | null;
  now: Date;
}): Promise<ResortWeatherResponse> {
  const { resort, db, now } = input;
  const { from, current, to } = timelineWindow(now);
  const specs = weatherPointsFor(resort);
  const stationIds = resort.snotelStationIds ?? [];
  const snotelFrom = new Date(current.getTime() - SNOTEL_HISTORY_DAYS * DAY_MS)
    .toISOString()
    .slice(0, 10);

  const [hours, observations, nwsHours, alerts] = db
    ? await Promise.all([
        weatherSeries(db, resort.slug, from, to),
        snotelObservations(db, stationIds, snotelFrom),
        nwsHourlySeries(db, resort.slug, current, to),
        activeWeatherAlerts(db, resort.slug, now),
      ])
    : [[], [], [], []];

  const points = specs.map((spec): WeatherPoint => {
    const rows = hours.filter((h) => h.point === spec.point);
    const past = rows.filter((h) => h.ts.getTime() <= current.getTime());
    const latest = past[past.length - 1];
    return {
      point: spec.point,
      lngLat: [spec.lng, spec.lat],
      elevationM: spec.elevationM,
      source: spec.derived ? "derived" : "registry",
      current: latest ? hourFromRow(latest) : null,
      hourly: rows.map(hourFromRow),
    };
  });

  const snotel = stationIds.map((stationId): SnotelStationReading => {
    const days = observations.filter((o) => o.stationId === stationId).map(observationFromRow);
    const withSnow = days.filter((d) => d.snowDepthCm !== null || d.sweMm !== null);
    return { stationId, latest: withSnow[withSnow.length - 1] ?? null, observations: days };
  });

  const fetched = hours.map((h) => h.fetchedAt.getTime());
  return {
    resortSlug: resort.slug,
    window: { from: from.toISOString(), to: to.toISOString() },
    points,
    snotel,
    nwsForecast: nwsHours.map(nwsHourFromRow),
    alerts: alerts.map(alertFromRow),
    fetchedAt: fetched.length ? new Date(Math.max(...fetched)).toISOString() : null,
  };
}
