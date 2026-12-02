import type {
  NewNwsHourly,
  NewSnotelDaily,
  NewWeatherAlert,
  NewWeatherHourly,
} from "@firstchair/db";
import {
  NWS_SOURCE,
  OPEN_METEO_SOURCE,
  type NwsAlert,
  type NwsHour,
  type PointSeries,
  type SnotelDay,
} from "@firstchair/weather";

export function weatherHourlyRows(
  resortSlug: string,
  series: readonly PointSeries[],
  fetchedAt: Date,
): NewWeatherHourly[] {
  return series.flatMap(({ point, elevationM, hours }) =>
    hours.map(({ ts, elevationM: modelElevation, ...values }) => ({
      resortSlug,
      point,
      ts,
      elevationM: modelElevation ?? elevationM,
      ...values,
      isForecast: ts.getTime() > fetchedAt.getTime(),
      source: OPEN_METEO_SOURCE,
      fetchedAt,
    })),
  );
}

export function nwsHourlyRows(
  resortSlug: string,
  hours: readonly NwsHour[],
  fetchedAt: Date,
): NewNwsHourly[] {
  return hours.map((hour) => ({ resortSlug, ...hour, source: NWS_SOURCE, fetchedAt }));
}

export function weatherAlertRows(
  resortSlug: string,
  alerts: readonly NwsAlert[],
  fetchedAt: Date,
): NewWeatherAlert[] {
  // NWS can list one alert under both the zone and the county; keep it once.
  const unique = new Map(alerts.map((a) => [a.id, a]));
  return [...unique.values()].map(({ id, ...alert }) => ({
    resortSlug,
    alertId: id,
    ...alert,
    source: NWS_SOURCE,
    fetchedAt,
  }));
}

export function snotelRows(days: readonly SnotelDay[], fetchedAt: Date): NewSnotelDaily[] {
  return days.map((day) => ({ ...day, fetchedAt }));
}
