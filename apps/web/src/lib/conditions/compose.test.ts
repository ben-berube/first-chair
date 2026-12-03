import { getResort, RESORTS, type Resort } from "@firstchair/resorts";
import { PAST_HOURS, weatherPointsFor } from "@firstchair/weather";
import { syntheticStormSeries } from "@firstchair/weather/testing";
import { describe, expect, it } from "vitest";

import type { ActiveAlert, ResortWeatherResponse, SnotelObservation } from "@/lib/weather/read";

import { alertKind, composeConditions, officeUrl, type ConditionsInput } from "./compose";
import { ConditionsSchema } from "./schema";

const HOUR_MS = 60 * 60 * 1000;
/** 11:20 in Denver. The synthetic storms are 110 hours back, 30 back, and 20 ahead of the current hour. */
const NOW = Date.parse("2026-12-03T18:20:00Z");
const CURRENT = Date.parse("2026-12-03T18:00:00Z");
const copper = getResort("copper-mountain")!;
const abroad = RESORTS.find((r) => r.country !== "US")!;

const snotelDay = (date: string, snowDepthCm: number | null): SnotelObservation => ({
  date,
  snowDepthCm,
  sweMm: null,
  precipAccumMm: null,
  tempMinC: null,
  tempMaxC: null,
  tempAvgC: null,
  source: "snotel",
});

const alert = (event: string, extra: Partial<ActiveAlert> = {}): ActiveAlert => ({
  id: `urn:${event}`,
  event,
  headline: `${event} issued by NWS Boulder CO`,
  severity: "Moderate",
  urgency: "Expected",
  certainty: "Likely",
  areaDesc: "Gore and Park Ranges",
  description: null,
  instruction: null,
  url: null,
  senderName: "NWS Boulder CO",
  office: "BOU",
  sentAt: "2026-12-03T10:00:00.000Z",
  onsetAt: "2026-12-03T17:00:00.000Z",
  expiresAt: "2026-12-04T12:00:00.000Z",
  endsAt: "2026-12-05T00:00:00.000Z",
  source: "nws",
  ...extra,
});

function weatherFor(resort: Resort, extra: Partial<ResortWeatherResponse> = {}) {
  const specs = weatherPointsFor(resort);
  const series = syntheticStormSeries({ now: new Date(NOW), points: specs });
  return {
    resortSlug: resort.slug,
    window: {
      from: new Date(CURRENT - PAST_HOURS * HOUR_MS).toISOString(),
      to: series[0]!.hours.at(-1)!.ts.toISOString(),
    },
    points: series.map(({ point, elevationM, hours }) => {
      const spec = specs.find((s) => s.point === point)!;
      const hourly = hours.map((h) => ({
        ts: h.ts.toISOString(),
        isForecast: h.ts.getTime() > CURRENT,
        temperatureC: h.temperatureC,
        snowfallCm: h.snowfallCm,
        snowDepthCm: h.snowDepthCm,
        precipitationMm: h.precipitationMm,
        windSpeedKmh: h.windSpeedKmh,
        windGustsKmh: h.windGustsKmh,
        windDirectionDeg: h.windDirectionDeg,
        weatherCode: h.weatherCode,
        cloudCoverPct: h.cloudCoverPct,
        freezingLevelM: h.freezingLevelM,
        source: "open-meteo" as const,
      }));
      return {
        point,
        lngLat: [spec.lng, spec.lat] as [number, number],
        elevationM,
        source: spec.derived ? ("derived" as const) : ("registry" as const),
        current: hourly[PAST_HOURS] ?? null,
        hourly,
      };
    }),
    snotel: (resort.snotelStationIds ?? []).map((stationId, i) => ({
      stationId,
      latest: null,
      observations: [
        snotelDay("2026-11-28", 100 + i),
        snotelDay("2026-11-30", 120 + i),
        snotelDay("2026-12-02", 127 + i),
        snotelDay("2026-12-03", null),
      ],
    })),
    nwsForecast: [],
    alerts: [],
    fetchedAt: new Date(NOW).toISOString(),
    ...extra,
  } satisfies ResortWeatherResponse;
}

/** Copper's recorded report for Dec 1: 0 in 24 and 48 hours, 9 in a week, 18 in base, 23 for the season. */
const copperReport = {
  resortSlug: "copper-mountain",
  new24h: 0,
  new48h: 0,
  new7d: 22.86,
  baseDepth: 45.72,
  seasonTotal: 58.42,
  observedAt: "2026-12-03T12:00:00.000Z",
};

const compose = (overrides: Partial<ConditionsInput> = {}) =>
  ConditionsSchema.parse(
    composeConditions({
      resort: copper,
      status: { coverage: "live", snow: copperReport, stale: false },
      weather: weatherFor(copper),
      at: NOW,
      now: NOW,
      ...overrides,
    }),
  );

describe("composeConditions", () => {
  it("puts Copper's report first, with the model beside it, and a source on every number", () => {
    const c = compose();
    expect(c).toMatchObject({
      resortSlug: "copper-mountain",
      isNow: true,
      units: { snow: "cm", depth: "cm", temperature: "C", speed: "km/h", elevation: "m" },
      defaultUnitSystem: "imperial",
      report: {
        status: "reported",
        observedAt: copperReport.observedAt,
        stale: false,
        url: "https://www.coppercolorado.com/the-mountain/conditions-weather/snow-report/",
      },
    });
    const reported = (value: number) => ({
      value,
      source: "resort-report",
      at: copperReport.observedAt,
      estimate: false,
    });
    expect(c.newSnow.h24.report).toEqual(reported(0));
    expect(c.newSnow.h48.report).toEqual(reported(0));
    expect(c.newSnow.d7.report).toEqual(reported(22.86));
    expect(c.baseDepth.report).toEqual(reported(45.72));
    expect(c.seasonTotal).toEqual(reported(58.42));
    expect(c.surface).toBeNull();
    for (const total of Object.values(c.newSnow)) {
      expect(total.model).toMatchObject({ source: "open-meteo", estimate: true, point: "summit" });
    }
    // The week includes the flurries 30 hours back and the big storm 110 hours back.
    expect(c.newSnow.d7.model!.value).toBeGreaterThan(c.newSnow.h48.model!.value);
    expect(c.newSnow.h48.model!.value).toBeGreaterThan(0);
  });

  it("reads the nearest SNOTEL station's newest depth on or before the resort's local day", () => {
    expect(compose().baseDepth.snotel).toEqual({
      value: 127,
      source: "snotel",
      at: "2026-12-02",
      estimate: false,
      stationId: "415:CO:SNTL",
    });
  });

  it("gives temperature and wind at base and summit, colder and windier on top, and the freezing level", () => {
    const { elevations, freezingLevel } = compose();
    expect(elevations.map((e) => [e.point, e.elevation])).toEqual([
      ["base", 2960],
      ["summit", 3753],
    ]);
    const [base, summit] = elevations;
    expect(summit!.temperature!.value).toBeLessThan(base!.temperature!.value);
    expect(summit!.wind!.speed).toBeGreaterThan(base!.wind!.speed);
    expect(base!.temperature).toMatchObject({
      source: "open-meteo",
      at: "2026-12-03T18:00:00.000Z",
    });
    expect(summit!.wind).toMatchObject({ source: "open-meteo", compass: "WSW", estimate: true });
    expect(freezingLevel).toMatchObject({ value: 2100, source: "open-meteo", point: "summit" });
  });

  it("finds the storm 20 hours out and says roughly how much it brings", () => {
    const { nextStorm } = compose();
    expect(nextStorm).toMatchObject({
      kind: "storm",
      startsAt: new Date(CURRENT + 20 * HOUR_MS).toISOString(),
      point: "summit",
      source: "open-meteo",
    });
    if (nextStorm.kind !== "storm") throw new Error("expected a storm");
    expect(nextStorm.total).toBeGreaterThan(15);
    expect(nextStorm.total).toBeLessThan(20);
    expect(nextStorm.peak12h).toBeGreaterThan(5);
  });

  it("lays seven days back and three ahead on the timeline's axis, adding up to the model's week", () => {
    const c = compose();
    const { days } = c.snowfall;
    expect(days.map((d) => d.forecast)).toEqual([...Array(7).fill(false), ...Array(3).fill(true)]);
    expect(days[0]!.from).toBe(new Date(NOW - 168 * HOUR_MS).toISOString());
    expect(days[6]!.to).toBe(new Date(NOW).toISOString());
    expect(days[9]!.to).toBe(new Date(CURRENT + 71 * HOUR_MS).toISOString());
    const week = days.filter((d) => !d.forecast).reduce((sum, d) => sum + d.snowfall, 0);
    expect(week).toBeCloseTo(c.newSnow.d7.model!.value, 0);
    // The big storm ran from 110 to 80 hours back: days 4 and 5 back.
    expect(days[2]!.snowfall).toBeGreaterThan(5);
    expect(days[0]!.snowfall).toBe(0);
  });

  it("still gives a complete panel for a resort with no adapter, marking the report rows", () => {
    const c = compose({ status: { coverage: "none", snow: null, stale: false } });
    expect(c.report).toMatchObject({ status: "no-adapter", observedAt: null });
    expect(c.newSnow.h24).toEqual({ report: null, model: expect.objectContaining({ value: 0 }) });
    expect(c.newSnow.d7.model!.value).toBeGreaterThan(0);
    expect(c.baseDepth).toEqual({ report: null, snotel: expect.objectContaining({ value: 127 }) });
    expect(c.seasonTotal).toBeNull();
    expect(c.elevations).toHaveLength(2);
    expect(c.nextStorm.kind).toBe("storm");
  });

  it("says when an adapter has no report yet and when status could not be read", () => {
    expect(compose({ status: { coverage: "live", snow: null, stale: true } }).report).toMatchObject(
      {
        status: "no-report",
        stale: true,
      },
    );
    expect(compose({ status: null }).report.status).toBe("unavailable");
  });

  it("follows the timeline: an earlier moment drops the report for the model and SNOTEL of that day", () => {
    const at = CURRENT - 80 * HOUR_MS;
    const c = compose({ at });
    expect(c).toMatchObject({ at: new Date(at).toISOString(), isNow: false });
    expect(c.report).toMatchObject({
      status: "not-at-moment",
      observedAt: copperReport.observedAt,
    });
    expect(c.newSnow.h24.report).toBeNull();
    expect(c.baseDepth.report).toBeNull();
    expect(c.seasonTotal).toBeNull();
    expect(c.newSnow.h24.model!.value).toBeGreaterThan(10);
    // 80 hours back is 7 AM on Nov 30 in Denver.
    expect(c.baseDepth.snotel).toMatchObject({ value: 120, at: "2026-11-30" });
    expect(compose({ at: CURRENT - 120 * HOUR_MS }).baseDepth.snotel).toMatchObject({
      value: 100,
      at: "2026-11-28",
    });
    expect(c.elevations[1]!.temperature!.at).toBe(new Date(at).toISOString());
    // The snowfall strip stays on the timeline's axis wherever the moment is.
    expect(c.snowfall.days[6]!.to).toBe(new Date(NOW).toISOString());
  });

  it("leaves a model window empty rather than undercounting before the first hour of data", () => {
    const c = compose({ at: CURRENT - 140 * HOUR_MS });
    expect(c.newSnow.h24.model).not.toBeNull();
    expect(c.newSnow.d7.model).toBeNull();
  });

  it("calls the days after the forecast storm dry", () => {
    const { nextStorm } = compose({ at: CURRENT + 45 * HOUR_MS });
    expect(nextStorm).toMatchObject({
      kind: "dry",
      through: new Date(CURRENT + 71 * HOUR_MS).toISOString(),
    });
  });

  it("is empty but valid with no weather", () => {
    const c = compose({ weather: null });
    expect(c.nextStorm).toEqual({ kind: "unknown" });
    expect(c.elevations).toEqual([]);
    expect(c.freezingLevel).toBeNull();
    expect(c.snowfall.days).toEqual([]);
    expect(c.newSnow.h24).toEqual({ report: expect.objectContaining({ value: 0 }), model: null });
    expect(c.baseDepth.snotel).toBeNull();
  });

  it("keeps winter storm, wind, and avalanche alerts and links each to its office", () => {
    const weather = weatherFor(copper, {
      alerts: [
        alert("Winter Storm Warning"),
        alert("Flood Watch"),
        alert("High Wind Warning", { office: null }),
        alert("Wind Chill Advisory"),
        alert("Avalanche Warning", { endsAt: null }),
      ],
    });
    const { alerts } = compose({ weather });
    expect(alerts.supported).toBe(true);
    expect(alerts.items.map((a) => [a.event, a.kind, a.officeUrl])).toEqual([
      ["Winter Storm Warning", "winter", "https://www.weather.gov/bou/"],
      [
        "High Wind Warning",
        "wind",
        "https://forecast.weather.gov/MapClick.php?lat=39.47799&lon=-106.15843",
      ],
      ["Avalanche Warning", "avalanche", "https://www.weather.gov/bou/"],
    ]);
    expect(alerts.items[2]!.endsAt).toBe("2026-12-04T12:00:00.000Z");
  });

  it("shows alerts that bear on the moment: not after they end, and not before they begin", () => {
    const weather = weatherFor(copper, {
      alerts: [
        alert("Winter Storm Warning"),
        alert("Winter Storm Watch", { onsetAt: "2026-12-04T18:00:00.000Z" }),
      ],
    });
    const events = (at: number) => compose({ weather, at }).alerts.items.map((a) => a.event);
    expect(events(NOW)).toEqual(["Winter Storm Warning", "Winter Storm Watch"]);
    expect(events(Date.parse("2026-12-05T06:00:00Z"))).toEqual([]);
    expect(events(Date.parse("2026-12-04T20:00:00Z"))).toEqual([
      "Winter Storm Warning",
      "Winter Storm Watch",
    ]);
    expect(events(Date.parse("2026-12-03T17:30:00Z"))).toEqual(["Winter Storm Warning"]);
    expect(events(Date.parse("2026-12-02T12:00:00Z"))).toEqual([]);
  });

  it("skips alerts outside the US and defaults to metric there", () => {
    const c = compose({
      resort: abroad,
      status: { coverage: "none", snow: null, stale: false },
      weather: weatherFor(abroad, { alerts: [alert("Winter Storm Warning")] }),
    });
    expect(c.alerts).toEqual({ supported: false, items: [] });
    expect(c.baseDepth.snotel).toBeNull();
    expect(c.defaultUnitSystem).toBe(abroad.country === "CA" ? "imperial" : "metric");
  });
});

describe("alertKind", () => {
  it.each([
    ["Winter Storm Warning", "winter"],
    ["Winter Weather Advisory", "winter"],
    ["Blizzard Warning", "winter"],
    ["Snow Squall Warning", "winter"],
    ["Ice Storm Warning", "winter"],
    ["High Wind Warning", "wind"],
    ["Wind Advisory", "wind"],
    ["Avalanche Watch", "avalanche"],
    ["Wind Chill Warning", null],
    ["Flood Watch", null],
    ["Red Flag Warning", null],
  ])("%s is %s", (event, kind) => expect(alertKind(event)).toBe(kind));
});

describe("officeUrl", () => {
  it("links the office's weather.gov page, or the resort's point forecast without one", () => {
    expect(officeUrl("SLC", copper)).toBe("https://www.weather.gov/slc/");
    expect(officeUrl(null, { center: [-111.6, 40.6] })).toBe(
      "https://forecast.weather.gov/MapClick.php?lat=40.6&lon=-111.6",
    );
  });
});
