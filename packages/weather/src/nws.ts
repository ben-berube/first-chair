import type { NwsGrid } from "@firstchair/resorts/schema";
import { z } from "zod";

import type { WeatherHttp } from "./http.ts";

export const NWS_API_URL = "https://api.weather.gov";
export const NWS_SOURCE = "nws";
const GEO_JSON = "application/geo+json";

/** The last path segment of an NWS zone URL, e.g. `.../zones/forecast/COZ034` -> `COZ034`. */
const zoneId = (url: string) => url.slice(url.lastIndexOf("/") + 1);

const PointSchema = z.object({
  properties: z.object({
    gridId: z.string(),
    gridX: z.number().int(),
    gridY: z.number().int(),
    forecastZone: z.string(),
    county: z.string(),
  }),
});

export function parseNwsPoint(body: unknown): NwsGrid {
  const p = PointSchema.parse(body).properties;
  return {
    gridId: p.gridId,
    gridX: p.gridX,
    gridY: p.gridY,
    forecastZone: zoneId(p.forecastZone),
    county: zoneId(p.county),
  };
}

/** NWS redirects requests with more than four decimals, so coordinates are rounded to four. */
export function nwsPointUrl(lat: number, lng: number): string {
  return `${NWS_API_URL}/points/${lat.toFixed(4)},${lng.toFixed(4)}`;
}

export async function resolveNwsGrid(
  http: WeatherHttp,
  lat: number,
  lng: number,
): Promise<NwsGrid> {
  return parseNwsPoint(await http.getJson(nwsPointUrl(lat, lng), { accept: GEO_JSON }));
}

export type NwsHour = {
  ts: Date;
  temperatureC: number | null;
  /** The upper end when NWS gives a range like "10 to 20 mph". */
  windSpeedKmh: number | null;
  /** Compass point, e.g. `NW`. */
  windDirection: string | null;
  precipProbabilityPct: number | null;
  relativeHumidityPct: number | null;
  shortForecast: string | null;
  isDaytime: boolean | null;
};

const QuantitySchema = z.object({ value: z.number().nullable() }).nullish();

const HourlySchema = z.object({
  properties: z.object({
    periods: z.array(
      z.object({
        startTime: z.string(),
        isDaytime: z.boolean().nullish(),
        temperature: z.number().nullish(),
        temperatureUnit: z.string().nullish(),
        windSpeed: z.string().nullish(),
        windDirection: z.string().nullish(),
        shortForecast: z.string().nullish(),
        probabilityOfPrecipitation: QuantitySchema,
        relativeHumidity: QuantitySchema,
      }),
    ),
  }),
});

const round1 = (n: number) => Math.round(n * 10) / 10;

/** "10 mph", "5 to 15 mph", "16 km/h", "20 kt" -> km/h, taking the top of a range. */
export function parseWindSpeedKmh(text: string | null | undefined): number | null {
  if (!text) return null;
  const numbers = [...text.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
  if (numbers.length === 0) return null;
  const top = Math.max(...numbers);
  if (/km\/h/i.test(text)) return top;
  if (/\bkt\b|knot/i.test(text)) return round1(top * 1.852);
  return round1(top * 1.609344);
}

export function parseNwsHourly(body: unknown): NwsHour[] {
  return HourlySchema.parse(body).properties.periods.map((p) => {
    const temp = p.temperature ?? null;
    return {
      ts: new Date(p.startTime),
      temperatureC:
        temp === null ? null : p.temperatureUnit === "F" ? round1(((temp - 32) * 5) / 9) : temp,
      windSpeedKmh: parseWindSpeedKmh(p.windSpeed),
      windDirection: p.windDirection || null,
      precipProbabilityPct: p.probabilityOfPrecipitation?.value ?? null,
      relativeHumidityPct: p.relativeHumidity?.value ?? null,
      shortForecast: p.shortForecast ?? null,
      isDaytime: p.isDaytime ?? null,
    };
  });
}

export function nwsHourlyUrl(grid: NwsGrid): string {
  return `${NWS_API_URL}/gridpoints/${grid.gridId}/${grid.gridX},${grid.gridY}/forecast/hourly?units=si`;
}

export async function fetchNwsHourly(http: WeatherHttp, grid: NwsGrid): Promise<NwsHour[]> {
  return parseNwsHourly(await http.getJson(nwsHourlyUrl(grid), { accept: GEO_JSON }));
}

export type NwsAlert = {
  /** NWS's alert id, e.g. `urn:oid:2.49.0.1.840.0.…`. */
  id: string;
  event: string;
  headline: string | null;
  severity: string | null;
  urgency: string | null;
  certainty: string | null;
  areaDesc: string | null;
  description: string | null;
  instruction: string | null;
  /** The alert's API URL. */
  url: string | null;
  /** The issuing office by name, e.g. `NWS Boulder CO`. */
  senderName: string | null;
  /** The issuing forecast office's three-letter id, e.g. `BOU`, from the product's AWIPS identifier. */
  office: string | null;
  sentAt: Date | null;
  onsetAt: Date | null;
  expiresAt: Date | null;
  endsAt: Date | null;
};

/** AWIPS product ids are the product category then the office, e.g. `WSWBOU` for a Boulder winter storm product. */
export function officeFromAwipsId(awipsId: string | null | undefined): string | null {
  const match = /^[A-Z0-9]{3}([A-Z]{3})$/.exec(awipsId?.trim() ?? "");
  return match?.[1] ?? null;
}

const optionalDate = z
  .string()
  .nullish()
  .transform((s) => (s ? new Date(s) : null));

const AlertsSchema = z.object({
  features: z.array(
    z.object({
      id: z.string().nullish(),
      properties: z.object({
        id: z.string(),
        event: z.string(),
        status: z.string().nullish(),
        messageType: z.string().nullish(),
        headline: z.string().nullish(),
        severity: z.string().nullish(),
        urgency: z.string().nullish(),
        certainty: z.string().nullish(),
        areaDesc: z.string().nullish(),
        description: z.string().nullish(),
        instruction: z.string().nullish(),
        senderName: z.string().nullish(),
        parameters: z.object({ AWIPSidentifier: z.array(z.string()).nullish() }).nullish(),
        sent: optionalDate,
        onset: optionalDate,
        expires: optionalDate,
        ends: optionalDate,
      }),
    }),
  ),
});

/** Real alerts only: exercises, tests, and cancellations are dropped. */
export function parseNwsAlerts(body: unknown): NwsAlert[] {
  return AlertsSchema.parse(body)
    .features.filter(
      (f) =>
        (f.properties.status ?? "Actual") === "Actual" && f.properties.messageType !== "Cancel",
    )
    .map(({ id, properties: p }) => ({
      id: p.id,
      event: p.event,
      headline: p.headline ?? null,
      severity: p.severity ?? null,
      urgency: p.urgency ?? null,
      certainty: p.certainty ?? null,
      areaDesc: p.areaDesc ?? null,
      description: p.description ?? null,
      instruction: p.instruction ?? null,
      url: id ?? null,
      senderName: p.senderName ?? null,
      office: officeFromAwipsId(p.parameters?.AWIPSidentifier?.[0]),
      sentAt: p.sent,
      onsetAt: p.onset,
      expiresAt: p.expires,
      endsAt: p.ends,
    }));
}

export function nwsAlertsUrl(grid: Pick<NwsGrid, "forecastZone" | "county">): string {
  return `${NWS_API_URL}/alerts/active?zone=${grid.forecastZone},${grid.county}`;
}

/** Active alerts for the resort's forecast zone and county. */
export async function fetchNwsAlerts(
  http: WeatherHttp,
  grid: Pick<NwsGrid, "forecastZone" | "county">,
): Promise<NwsAlert[]> {
  return parseNwsAlerts(await http.getJson(nwsAlertsUrl(grid), { accept: GEO_JSON }));
}
