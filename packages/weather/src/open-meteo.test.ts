import { describe, expect, it } from "vitest";

import { createWeatherHttp } from "./http.ts";
import {
  archiveUrl,
  fetchResortForecasts,
  forecastUrl,
  MAX_POINTS_PER_REQUEST,
  parseOpenMeteo,
} from "./open-meteo.ts";
import type { WeatherPointSpec } from "./points.ts";
import { createFakeWeatherFetch } from "./testing.ts";

const points: WeatherPointSpec[] = [
  { point: "base", lng: -106.146, lat: 39.49878, elevationM: 2960, derived: false },
  { point: "summit", lng: -106.15693, lat: 39.47177, elevationM: 3753, derived: false },
];

/** Trimmed from the documented response shape for `timeformat=unixtime`. */
const location = (elevation: number, hourly: Record<string, (number | null)[]>) => ({
  latitude: 39.5,
  longitude: -106.15,
  elevation,
  generationtime_ms: 0.4,
  utc_offset_seconds: 0,
  timezone: "GMT",
  hourly_units: { time: "unixtime" },
  hourly: { time: [1796122800, 1796126400], ...hourly },
});

describe("Open-Meteo", () => {
  it("asks for every variable at each point's elevation over the 240-hour window", () => {
    const url = new URL(forecastUrl(points));
    expect(url.origin + url.pathname).toBe("https://api.open-meteo.com/v1/forecast");
    expect(url.searchParams.get("latitude")).toBe("39.49878,39.47177");
    expect(url.searchParams.get("longitude")).toBe("-106.146,-106.15693");
    expect(url.searchParams.get("elevation")).toBe("2960,3753");
    expect(url.searchParams.get("past_hours")).toBe("168");
    expect(url.searchParams.get("forecast_hours")).toBe("72");
    expect(url.searchParams.get("timeformat")).toBe("unixtime");
    expect(url.searchParams.get("hourly")?.split(",")).toEqual([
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
    ]);
  });

  it("builds archive URLs without the freezing level the reanalysis lacks", () => {
    const url = new URL(archiveUrl(points, "2026-11-01", "2026-11-07"));
    expect(url.hostname).toBe("archive-api.open-meteo.com");
    expect(url.searchParams.get("start_date")).toBe("2026-11-01");
    expect(url.searchParams.get("hourly")).not.toContain("freezing_level_height");
  });

  it("parses one series per point in order, converting snow depth from meters to cm", () => {
    const body = [
      location(2960, {
        temperature_2m: [-3.2, -4.1],
        snow_depth: [0.81, 0.83],
        snowfall: [0, 0.7],
      }),
      location(3753, {
        temperature_2m: [-9.8, null],
        snow_depth: [1.24, 1.25],
        weather_code: [71, 73],
      }),
    ];
    const [base, summit] = parseOpenMeteo(body, points);
    expect(base!.point).toBe("base");
    expect(base!.hours[0]).toEqual({
      ts: new Date(1796122800 * 1000),
      elevationM: 2960,
      temperatureC: -3.2,
      snowfallCm: 0,
      snowDepthCm: 81,
      precipitationMm: null,
      windSpeedKmh: null,
      windGustsKmh: null,
      windDirectionDeg: null,
      weatherCode: null,
      cloudCoverPct: null,
      freezingLevelM: null,
    });
    expect(summit!.hours.map((h) => [h.temperatureC, h.snowDepthCm, h.weatherCode])).toEqual([
      [-9.8, 124, 71],
      [null, 125, 73],
    ]);
  });

  it("accepts the bare object Open-Meteo returns for a single location", () => {
    const [only] = parseOpenMeteo(location(2960, { temperature_2m: [1, 2] }), [points[0]!]);
    expect(only!.hours.map((h) => h.temperatureC)).toEqual([1, 2]);
  });

  it("rejects a response with the wrong number of locations", () => {
    expect(() => parseOpenMeteo([location(2960, {})], points)).toThrow("1 locations for 2 points");
  });

  it("packs whole resorts into requests and fails only the batch that errored", async () => {
    const now = new Date("2026-12-02T18:20:00Z");
    const resorts = Array.from({ length: 12 }, (_, i) => ({
      slug: `r${i}`,
      points: points
        .map((p) => ({ ...p, lat: p.lat + i / 100 }))
        .concat({ ...points[0]!, point: "mid" }),
    }));
    const fake = createFakeWeatherFetch({ now, failures: { "latitude=39.59878": 500 } });
    const http = createWeatherHttp({ fetch: fake.fetch, sleep: async () => {} });

    const results = await fetchResortForecasts(http, resorts);
    const forecastRequests = fake.requests.filter((u) => u.includes("open-meteo"));
    // 12 resorts x 3 points at 30 points a request: two batches, the second retried on 500.
    expect(MAX_POINTS_PER_REQUEST).toBe(30);
    expect(new Set(forecastRequests).size).toBe(2);
    expect(results.filter((r) => r.ok).map((r) => r.slug)).toEqual(
      Array.from({ length: 10 }, (_, i) => `r${i}`),
    );
    const failed = results.filter((r) => !r.ok);
    expect(failed.map((r) => r.slug)).toEqual(["r10", "r11"]);
    const first = results[0];
    expect(first?.ok && first.series.map((s) => [s.point, s.hours.length])).toEqual([
      ["base", 240],
      ["summit", 240],
      ["mid", 240],
    ]);
  });
});
