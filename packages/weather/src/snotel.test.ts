import { describe, expect, it } from "vitest";

import {
  nearestSnotelStations,
  parseSnotelDaily,
  parseSnotelStations,
  snotelDailyUrl,
  snotelStationsUrl,
  type SnotelStation,
} from "./snotel.ts";

describe("SNOTEL", () => {
  it("lists active SNOTEL stations with elevations in meters", () => {
    expect(snotelStationsUrl()).toContain("stationTriplets=*%3A*%3ASNTL");
    const stations = parseSnotelStations([
      {
        stationTriplet: "415:CO:SNTL",
        stationId: "415",
        stateCode: "CO",
        networkCode: "SNTL",
        name: "Copper Mountain",
        countyName: "Summit",
        elevation: 10550,
        latitude: 39.48922,
        longitude: -106.17143,
      },
      {
        stationTriplet: "1234:CO:SNOW",
        name: "Snow course",
        elevation: 9000,
        latitude: 39,
        longitude: -106,
      },
      {
        stationTriplet: "999:CO:SNTL",
        name: "No elevation",
        elevation: null,
        latitude: 39,
        longitude: -106,
      },
    ]);
    expect(stations).toEqual([
      {
        triplet: "415:CO:SNTL",
        name: "Copper Mountain",
        lat: 39.48922,
        lng: -106.17143,
        elevationM: 3216,
      },
    ]);
  });

  it("requests daily depth, SWE, precipitation, and temperature", () => {
    const url = new URL(snotelDailyUrl(["415:CO:SNTL", "485:CO:SNTL"], "2026-11-02", "2026-12-02"));
    expect(url.pathname).toBe("/awdbRestApi/services/v1/data");
    expect(url.searchParams.get("stationTriplets")).toBe("415:CO:SNTL,485:CO:SNTL");
    expect(url.searchParams.get("elements")).toBe("SNWD,WTEQ,PREC,TMIN,TMAX,TAVG");
    expect(url.searchParams.get("duration")).toBe("DAILY");
    expect(url.searchParams.get("beginDate")).toBe("2026-11-02");
  });

  it("merges each station's element series into one row per day, in metric", () => {
    const element = (
      elementCode: string,
      storedUnitCode: string,
      values: [string, number | null][],
    ) => ({
      stationElement: { elementCode, ordinal: 1, durationName: "DAILY", storedUnitCode },
      values: values.map(([date, value]) => ({ date, value })),
    });
    const days = parseSnotelDaily([
      {
        stationTriplet: "415:CO:SNTL",
        data: [
          element("SNWD", "in", [
            ["2026-12-01", 24],
            ["2026-12-02", 26],
          ]),
          element("WTEQ", "in", [
            ["2026-12-01", 5.1],
            ["2026-12-02", null],
          ]),
          element("TAVG", "degF", [["2026-12-01", 14]]),
          element("SNDN", "pct", [["2026-12-01", 21]]),
        ],
      },
      { stationTriplet: "485:CO:SNTL", data: [element("SNWD", "cm", [["2026-12-01 00:00", 70]])] },
    ]);
    expect(days).toEqual([
      {
        stationId: "415:CO:SNTL",
        date: "2026-12-01",
        snowDepthCm: 61,
        sweMm: 129.5,
        precipAccumMm: null,
        tempMinC: null,
        tempMaxC: null,
        tempAvgC: -10,
      },
      {
        stationId: "415:CO:SNTL",
        date: "2026-12-02",
        snowDepthCm: 66,
        sweMm: null,
        precipAccumMm: null,
        tempMinC: null,
        tempMaxC: null,
        tempAvgC: null,
      },
      {
        stationId: "485:CO:SNTL",
        date: "2026-12-01",
        snowDepthCm: 70,
        sweMm: null,
        precipAccumMm: null,
        tempMinC: null,
        tempMaxC: null,
        tempAvgC: null,
      },
    ]);
  });

  it("picks up to three stations within 25 km inside the resort's elevation span, nearest first", () => {
    const copper = {
      center: [-106.15843, 39.47799] as [number, number],
      elevation: { base: 2960, summit: 3753 },
    };
    const station = (
      triplet: string,
      lat: number,
      lng: number,
      elevationM: number,
    ): SnotelStation => ({
      triplet,
      name: triplet,
      lat,
      lng,
      elevationM,
    });
    const picked = nearestSnotelStations(copper, [
      station("485:CO:SNTL", 39.3675, -106.1977, 3475), // Fremont Pass, ~13 km
      station("415:CO:SNTL", 39.4892, -106.1714, 3216), // Copper Mountain, ~2 km
      station("far:CO:SNTL", 39.7, -106.15, 3000), // ~25 km north, just over
      station("low:CO:SNTL", 39.5, -106.1, 2500), // too low
      station("hi1:CO:SNTL", 39.45, -106.15, 3700),
      station("hi2:CO:SNTL", 39.44, -106.15, 3800),
    ]);
    expect(picked.map((s) => s.triplet)).toEqual(["415:CO:SNTL", "hi1:CO:SNTL", "hi2:CO:SNTL"]);
    expect(picked[0]!.distanceKm).toBeLessThan(2);
    expect(
      nearestSnotelStations(copper, [station("485:CO:SNTL", 39.3675, -106.1977, 3475)])[0]
        ?.distanceKm,
    ).toBeCloseTo(12.8, 0);
  });
});
