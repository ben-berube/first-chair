import type { Resort } from "@firstchair/resorts/schema";
import { z } from "zod";

import type { WeatherHttp } from "./http.ts";

export const AWDB_API_URL = "https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1";
export const SNOTEL_SOURCE = "snotel";
export const SNOTEL_HISTORY_DAYS = 30;
/** Stations per `/data` request. */
export const MAX_STATIONS_PER_REQUEST = 25;

const FEET_TO_M = 0.3048;

export type SnotelStation = {
  /** `415:CO:SNTL` */
  triplet: string;
  name: string;
  lat: number;
  lng: number;
  elevationM: number;
};

const StationsSchema = z.array(
  z.object({
    stationTriplet: z.string(),
    name: z.string(),
    latitude: z.number(),
    longitude: z.number(),
    /** Feet. */
    elevation: z.number().nullish(),
  }),
);

export function parseSnotelStations(body: unknown): SnotelStation[] {
  return StationsSchema.parse(body)
    .filter((s) => s.stationTriplet.endsWith(":SNTL") && s.elevation != null)
    .map((s) => ({
      triplet: s.stationTriplet,
      name: s.name,
      lat: s.latitude,
      lng: s.longitude,
      elevationM: Math.round(s.elevation! * FEET_TO_M),
    }));
}

export function snotelStationsUrl(): string {
  const params = new URLSearchParams({
    stationTriplets: "*:*:SNTL",
    activeOnly: "true",
    returnForecastPointMetadata: "false",
    returnReservoirMetadata: "false",
    returnStationElements: "false",
  });
  return `${AWDB_API_URL}/stations?${params}`;
}

/** Every active SNOTEL station in the network, about 900. */
export async function fetchSnotelStations(http: WeatherHttp): Promise<SnotelStation[]> {
  return parseSnotelStations(await http.getJson(snotelStationsUrl()));
}

export type SnotelDay = {
  stationId: string;
  /** `YYYY-MM-DD`, the station's local day. */
  date: string;
  snowDepthCm: number | null;
  sweMm: number | null;
  precipAccumMm: number | null;
  tempMinC: number | null;
  tempMaxC: number | null;
  tempAvgC: number | null;
};

const ELEMENTS = {
  SNWD: "snowDepthCm",
  WTEQ: "sweMm",
  PREC: "precipAccumMm",
  TMIN: "tempMinC",
  TMAX: "tempMaxC",
  TAVG: "tempAvgC",
} as const satisfies Record<string, keyof SnotelDay>;

type ElementCode = keyof typeof ELEMENTS;

const DataSchema = z.array(
  z.object({
    stationTriplet: z.string(),
    data: z
      .array(
        z.object({
          stationElement: z.object({
            elementCode: z.string(),
            storedUnitCode: z.string().nullish(),
          }),
          values: z.array(z.object({ date: z.string(), value: z.number().nullish() })).nullish(),
        }),
      )
      .nullish(),
  }),
);

const round1 = (n: number) => Math.round(n * 10) / 10;

/** AWDB reports depth and SWE in inches and temperature in °F unless asked otherwise. */
function convert(code: ElementCode, unit: string | null | undefined, value: number): number {
  const u = (unit ?? "").toLowerCase();
  switch (code) {
    case "SNWD":
      return round1(u === "cm" ? value : u === "mm" ? value / 10 : value * 2.54);
    case "WTEQ":
    case "PREC":
      return round1(u === "mm" ? value : u === "cm" ? value * 10 : value * 25.4);
    case "TMIN":
    case "TMAX":
    case "TAVG":
      return round1(u === "degc" ? value : ((value - 32) * 5) / 9);
    default: {
      const unhandled: never = code;
      throw new Error(`unhandled SNOTEL element ${String(unhandled)}`);
    }
  }
}

const isElement = (code: string): code is ElementCode => Object.hasOwn(ELEMENTS, code);

export function parseSnotelDaily(body: unknown): SnotelDay[] {
  const days = new Map<string, SnotelDay>();
  for (const station of DataSchema.parse(body)) {
    for (const series of station.data ?? []) {
      const code = series.stationElement.elementCode;
      if (!isElement(code)) continue;
      for (const { date, value } of series.values ?? []) {
        const day = date.slice(0, 10);
        const key = `${station.stationTriplet} ${day}`;
        let row = days.get(key);
        if (!row) {
          row = {
            stationId: station.stationTriplet,
            date: day,
            snowDepthCm: null,
            sweMm: null,
            precipAccumMm: null,
            tempMinC: null,
            tempMaxC: null,
            tempAvgC: null,
          };
          days.set(key, row);
        }
        if (value != null) {
          row[ELEMENTS[code]] = convert(code, series.stationElement.storedUnitCode, value);
        }
      }
    }
  }
  return [...days.values()].sort(
    (a, b) => a.stationId.localeCompare(b.stationId) || a.date.localeCompare(b.date),
  );
}

export function snotelDailyUrl(triplets: readonly string[], begin: string, end: string): string {
  const params = new URLSearchParams({
    stationTriplets: triplets.join(","),
    elements: Object.keys(ELEMENTS).join(","),
    duration: "DAILY",
    beginDate: begin,
    endDate: end,
  });
  return `${AWDB_API_URL}/data?${params}`;
}

/** Daily snow depth, SWE, precipitation, and temperature for `triplets`, `begin` to `end` inclusive. */
export async function fetchSnotelDaily(
  http: WeatherHttp,
  triplets: readonly string[],
  begin: string,
  end: string,
): Promise<SnotelDay[]> {
  const out: SnotelDay[] = [];
  for (let i = 0; i < triplets.length; i += MAX_STATIONS_PER_REQUEST) {
    const batch = triplets.slice(i, i + MAX_STATIONS_PER_REQUEST);
    out.push(...parseSnotelDaily(await http.getJson(snotelDailyUrl(batch, begin, end))));
  }
  return out;
}

const EARTH_RADIUS_KM = 6371;
const rad = (deg: number) => (deg * Math.PI) / 180;

export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

export const SNOTEL_MATCH = {
  maxKm: 25,
  maxStations: 3,
  /** A station counts as similar in elevation within this many meters of the resort's base-to-summit span. */
  elevationSlackM: 300,
} as const;

export type NearbyStation = SnotelStation & { distanceKm: number };

/**
 * Up to three SNOTEL stations within 25 km of the resort center whose elevation falls inside the
 * resort's base-to-summit span, give or take 300 m. Nearest first.
 */
export function nearestSnotelStations(
  resort: Pick<Resort, "center" | "elevation">,
  stations: readonly SnotelStation[],
  options: Partial<typeof SNOTEL_MATCH> = {},
): NearbyStation[] {
  const { maxKm, maxStations, elevationSlackM } = { ...SNOTEL_MATCH, ...options };
  const center = { lng: resort.center[0], lat: resort.center[1] };
  const low = resort.elevation.base - elevationSlackM;
  const high = resort.elevation.summit + elevationSlackM;
  return stations
    .map((s) => ({ ...s, distanceKm: Math.round(distanceKm(center, s) * 10) / 10 }))
    .filter((s) => s.distanceKm <= maxKm && s.elevationM >= low && s.elevationM <= high)
    .sort((a, b) => a.distanceKm - b.distanceKm)
    .slice(0, maxStations);
}
