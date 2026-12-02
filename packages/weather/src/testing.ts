// Synthetic stand-ins for Open-Meteo, NWS, and NRCS AWDB, shaped like their documented responses.
// Values are made up but follow the request: temperature falls and wind rises with the `elevation`
// parameter, so tests can see that each point's elevation reaches the upstream. Not recorded data.

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export type FakeAlert = {
  id: string;
  event: string;
  headline?: string;
  severity?: string;
  expires: string;
  status?: string;
  messageType?: string;
};

export type FakeWeatherOptions = {
  now: Date;
  /** Active alerts NWS reports for any zone. */
  alerts?: () => FakeAlert[];
  /** SNOTEL triplets that return no data, as a wrong id would. */
  missingStations?: readonly string[];
  /** URL substrings that answer with this status instead. */
  failures?: Record<string, number>;
};

const numbers = (value: string | null) => (value ? value.split(",").map(Number) : []);
const round1 = (n: number) => Math.round(n * 10) / 10;

function openMeteoLocation(lat: number, lng: number, elevation: number, times: number[]) {
  const temperature = times.map((t, i) =>
    round1(12 - 0.0065 * elevation + 4 * Math.sin((i / 24) * 2 * Math.PI) + (t % 3)),
  );
  const wind = times.map((_, i) => round1(5 + elevation / 250 + (i % 5)));
  return {
    latitude: lat,
    longitude: lng,
    elevation,
    generationtime_ms: 1.2,
    utc_offset_seconds: 0,
    timezone: "GMT",
    timezone_abbreviation: "GMT",
    hourly_units: { time: "unixtime", temperature_2m: "°C", snow_depth: "m" },
    hourly: {
      time: times,
      temperature_2m: temperature,
      snowfall: times.map((_, i) => (i % 12 === 0 ? 1.4 : 0)),
      snow_depth: times.map(() => round1(0.5 + elevation / 4000)),
      wind_speed_10m: wind,
      wind_gusts_10m: wind.map((w) => round1(w * 1.6)),
      wind_direction_10m: times.map((_, i) => (270 + i) % 360),
      precipitation: times.map((_, i) => (i % 12 === 0 ? 1.1 : 0)),
      weather_code: times.map((_, i) => (i % 12 === 0 ? 73 : 3)),
      cloud_cover: times.map((_, i) => (i * 7) % 100),
      freezing_level_height: times.map(() => 2400),
    },
  };
}

function openMeteo(url: URL, now: Date) {
  const lats = numbers(url.searchParams.get("latitude"));
  const lngs = numbers(url.searchParams.get("longitude"));
  const elevations = numbers(url.searchParams.get("elevation"));
  const past = Number(url.searchParams.get("past_hours") ?? 0);
  const forecast = Number(url.searchParams.get("forecast_hours") ?? 24);
  const current = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
  const times = Array.from(
    { length: past + forecast },
    (_, i) => (current + (i - past) * HOUR_MS) / 1000,
  );
  const locations = lats.map((lat, i) => openMeteoLocation(lat, lngs[i]!, elevations[i]!, times));
  return locations.length === 1 ? locations[0] : locations;
}

function nwsHourly(now: Date) {
  const current = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
  return {
    type: "Feature",
    properties: {
      units: "si",
      updated: now.toISOString(),
      periods: Array.from({ length: 24 }, (_, i) => ({
        number: i + 1,
        startTime: new Date(current + i * HOUR_MS).toISOString(),
        endTime: new Date(current + (i + 1) * HOUR_MS).toISOString(),
        isDaytime: i < 10,
        temperature: -8 + (i % 6),
        temperatureUnit: "C",
        windSpeed: `${15 + i} km/h`,
        windDirection: "WNW",
        shortForecast: i % 4 === 0 ? "Snow Showers Likely" : "Mostly Cloudy",
        probabilityOfPrecipitation: { unitCode: "wmoUnit:percent", value: 40 + i },
        relativeHumidity: { unitCode: "wmoUnit:percent", value: 70 },
      })),
    },
  };
}

function nwsAlerts(alerts: FakeAlert[], now: Date) {
  return {
    type: "FeatureCollection",
    features: alerts.map((a) => ({
      id: `https://api.weather.gov/alerts/${a.id}`,
      type: "Feature",
      properties: {
        id: a.id,
        areaDesc: "Summit County",
        sent: now.toISOString(),
        effective: now.toISOString(),
        onset: now.toISOString(),
        expires: a.expires,
        ends: a.expires,
        status: a.status ?? "Actual",
        messageType: a.messageType ?? "Alert",
        category: "Met",
        severity: a.severity ?? "Moderate",
        certainty: "Likely",
        urgency: "Expected",
        event: a.event,
        senderName: "NWS Boulder CO",
        headline: a.headline ?? `${a.event} issued by NWS Boulder CO`,
        description: "Heavy snow expected. Total snow accumulations of 10 to 20 inches.",
        instruction: "Travel could be very difficult.",
      },
    })),
  };
}

function awdbData(url: URL, missing: ReadonlySet<string>) {
  const triplets = (url.searchParams.get("stationTriplets") ?? "").split(",").filter(Boolean);
  const begin = Date.parse(`${url.searchParams.get("beginDate")}T00:00:00Z`);
  const end = Date.parse(`${url.searchParams.get("endDate")}T00:00:00Z`);
  const dates: string[] = [];
  for (let t = begin; t <= end; t += DAY_MS) dates.push(new Date(t).toISOString().slice(0, 10));
  const series = (
    elementCode: string,
    storedUnitCode: string,
    value: (i: number) => number | null,
  ) => ({
    stationElement: { elementCode, ordinal: 1, durationName: "DAILY", storedUnitCode },
    values: dates.map((date, i) => ({ date, value: value(i) })),
  });
  return triplets
    .filter((t) => !missing.has(t))
    .map((stationTriplet) => ({
      stationTriplet,
      data: [
        series("SNWD", "in", (i) => 20 + i),
        series("WTEQ", "in", (i) => round1(4 + i * 0.2)),
        series("PREC", "in", (i) => round1(6 + i * 0.25)),
        series("TMIN", "degF", () => 10),
        series("TMAX", "degF", () => 28),
        series("TAVG", "degF", (i) => (i === 0 ? null : 19)),
      ],
    }));
}

/** A `fetch` that answers the weather sources' URLs with synthetic data and records every URL it saw. */
export function createFakeWeatherFetch(options: FakeWeatherOptions) {
  const requests: string[] = [];
  const missing = new Set(options.missingStations ?? []);
  const fetchImpl = (async (input: string | URL | Request) => {
    const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    requests.push(href);
    const json = (body: unknown, status = 200) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });
    for (const [needle, status] of Object.entries(options.failures ?? {})) {
      if (href.includes(needle)) return json({ error: true, reason: "synthetic failure" }, status);
    }
    const url = new URL(href);
    if (url.hostname.endsWith("open-meteo.com")) return json(openMeteo(url, options.now));
    if (url.hostname === "api.weather.gov") {
      if (url.pathname.startsWith("/points/")) {
        return json({
          properties: {
            gridId: "BOU",
            gridX: 50,
            gridY: 60,
            forecastZone: "https://api.weather.gov/zones/forecast/COZ034",
            county: "https://api.weather.gov/zones/county/COC117",
          },
        });
      }
      if (url.pathname.endsWith("/forecast/hourly")) return json(nwsHourly(options.now));
      if (url.pathname === "/alerts/active")
        return json(nwsAlerts(options.alerts?.() ?? [], options.now));
    }
    if (url.hostname === "wcc.sc.egov.usda.gov" && url.pathname.endsWith("/data")) {
      return json(awdbData(url, missing));
    }
    return json({ detail: `no fake for ${href}` }, 404);
  }) as typeof fetch;
  return { fetch: fetchImpl, requests };
}
