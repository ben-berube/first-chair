import { getAdapter } from "@firstchair/adapters";
import { latestFixture, runFixture } from "@firstchair/adapters/fixtures";
import { getResort } from "@firstchair/resorts";
import { describe, expect, it } from "vitest";

import type { ResortStatusResponse } from "@/lib/status/read";
import type { ResortWeatherResponse } from "@/lib/weather/read";

import {
  cachedPlannerGeometry,
  plannerGeometry,
  plannerResort,
  plannerStatus,
  plannerWeather,
} from "./input";
import { copperGeoFixture } from "./testing";

const resort = getResort("copper-mountain")!;
const fixture = copperGeoFixture();
const files = {
  runs: fixture.copper.geo.runs as unknown as Parameters<typeof plannerGeometry>[1]["runs"],
  lifts: fixture.copper.geo.lifts as unknown as Parameters<typeof plannerGeometry>[1]["lifts"],
};
const geometry = plannerGeometry(resort, files);

const emptyStatus: ResortStatusResponse = {
  resortSlug: resort.slug,
  coverage: "live",
  lifts: [],
  trails: [],
  snow: null,
  observedAt: null,
  fetchedAt: null,
  stale: false,
};

describe("plannerGeometry", () => {
  it("keeps the map's feature ids, area runs, and elevation profiles", () => {
    expect(geometry.runs.map((r) => r.id)).toEqual(fixture.copper.runs.map((r) => r.id));
    expect(geometry.lifts.map((l) => l.id)).toEqual(fixture.copper.lifts.map((l) => l.id));
    expect(geometry.runs.filter((r) => r.isArea).length).toBe(
      fixture.copper.runs.filter((r) => r.isArea).length,
    );
    expect(geometry.runs.find((r) => !r.isArea)!.elevationProfile?.heights.length).toBeGreaterThan(
      10,
    );
    expect([...geometry.graph.servingLift.values()].every((l) => l !== null)).toBe(true);
  });

  it("builds once per geo build", () => {
    const a = cachedPlannerGeometry(resort, files);
    expect(cachedPlannerGeometry(resort, files)).toBe(a);
    expect(cachedPlannerGeometry(resort, { ...files, runs: { ...files.runs } })).not.toBe(a);
  });

  it("takes the resort's center, time zone, and base from the registry", () => {
    expect(plannerResort(resort)).toEqual({
      slug: "copper-mountain",
      lng: resort.center[0],
      lat: resort.center[1],
      timezone: "America/Denver",
      base: resort.weatherPoints.base,
    });
  });
});

describe("plannerStatus", () => {
  it("matches the recorded Copper feed to features by name when the cron stored no ids", async () => {
    const result = await runFixture(
      getAdapter("copper-mountain"),
      latestFixture("copper-mountain")!,
    );
    const status = plannerStatus(
      { ...emptyStatus, lifts: result.lifts, trails: result.trails },
      geometry.index,
    );
    const liftIds = new Set(geometry.lifts.map((l) => l.id));
    const matchedLifts = Object.keys(status.lifts);
    expect(matchedLifts.length).toBeGreaterThan(result.lifts.length / 2);
    for (const id of matchedLifts) expect(liftIds.has(id)).toBe(true);
    expect(Object.keys(status.runs).length).toBeGreaterThan(result.trails.length / 2);
  });

  it("uses stored feature ids as they are", () => {
    const [lift] = geometry.lifts;
    const [run] = geometry.runs;
    const status = plannerStatus(
      {
        ...emptyStatus,
        lifts: [
          {
            resortSlug: resort.slug,
            sourceId: "x",
            name: "Not A Lift Name",
            status: "hold",
            observedAt: "2026-12-02T12:00:00Z",
            featureIds: [lift!.id],
          },
        ],
        trails: [
          {
            resortSlug: resort.slug,
            sourceId: "y",
            name: "Not A Run Name",
            status: "open",
            groomed: true,
            observedAt: "2026-12-02T12:00:00Z",
            featureId: run!.id,
          },
        ],
      },
      geometry.index,
    );
    expect(status).toEqual({
      lifts: { [lift!.id]: "hold" },
      runs: { [run!.id]: { status: "open", groomed: true } },
    });
  });
});

describe("plannerWeather", () => {
  it("passes each point's hours through and drops points with none", () => {
    const hour = {
      ts: "2027-01-15T16:00:00.000Z",
      isForecast: false,
      temperatureC: -8,
      snowfallCm: 1.5,
      snowDepthCm: 120,
      precipitationMm: 1.2,
      windSpeedKmh: 12,
      windGustsKmh: 20,
      windDirectionDeg: 270,
      weatherCode: 73,
      cloudCoverPct: 100,
      freezingLevelM: 1500,
      source: "open-meteo" as const,
    };
    const weather = {
      points: [
        {
          point: "base",
          lngLat: [0, 0],
          elevationM: 2960,
          source: "registry",
          current: hour,
          hourly: [hour],
        },
        {
          point: "summit",
          lngLat: [0, 0],
          elevationM: 3750,
          source: "registry",
          current: null,
          hourly: [],
        },
      ],
    } as unknown as ResortWeatherResponse;
    expect(plannerWeather(weather)).toEqual([
      {
        point: "base",
        elevationM: 2960,
        hours: [
          {
            ts: hour.ts,
            snowfallCm: 1.5,
            temperatureC: -8,
            windSpeedKmh: 12,
            windGustsKmh: 20,
            windDirectionDeg: 270,
            cloudCoverPct: 100,
            weatherCode: 73,
          },
        ],
      },
    ]);
  });
});
