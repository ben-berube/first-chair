import { getResort, RESORTS, type NwsGrid, type Resort } from "@firstchair/resorts";
import { createWeatherHttp } from "@firstchair/weather";
import { createFakeWeatherFetch } from "@firstchair/weather/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { runCronJob } from "../run";
import { createSnotelJob } from "./snotel";
import { createWeatherJob } from "./weather";

const now = new Date("2026-12-02T18:20:00Z");
const copper = getResort("copper-mountain")!;
const abroad = RESORTS.find((r) => r.country !== "US")!;

let logs: string[];
beforeEach(() => {
  logs = [];
  vi.spyOn(console, "log").mockImplementation((line: string) => {
    logs.push(line);
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const sourceRuns = () =>
  logs
    .map(
      (l) =>
        JSON.parse(l) as {
          event: string;
          adapter?: string;
          ok: boolean;
          counts: Record<string, number>;
          error: string | null;
        },
    )
    .filter((l) => l.event === "adapter_run");

function setup(options: Parameters<typeof createFakeWeatherFetch>[0] = { now }) {
  const fake = createFakeWeatherFetch(options);
  const http = createWeatherHttp({ fetch: fake.fetch, sleep: async () => {} });
  return { fake, http };
}

describe("weather job", () => {
  it("fetches every point for every resort and NWS for US resorts only, logging one run per source", async () => {
    const { fake, http } = setup();
    const gridCache = new Map<string, NwsGrid>();
    const job = createWeatherJob({ resorts: [copper, abroad], http, now: () => now, gridCache });

    const run = await runCronJob("weather", job, null, () => now);
    expect(run).toMatchObject({
      ok: true,
      counts: {
        resorts: 2,
        openMeteoRows: 2 * 3 * 240,
        openMeteoFailed: 0,
        nwsResorts: 1,
        nwsHours: 24,
        nwsFailed: 0,
      },
    });
    expect(sourceRuns().map((r) => [r.adapter, r.ok, r.counts])).toEqual([
      ["open-meteo", true, { resorts: 2, ok: 2, failed: 0, points: 6, rows: 1440 }],
      ["nws", true, { resorts: 1, ok: 1, failed: 0, alerts: 0, hours: 24, gridsResolved: 1 }],
    ]);
    expect(fake.requests.filter((u) => u.includes("open-meteo"))).toHaveLength(1);
    expect(fake.requests.some((u) => u.includes("/points/39.4780,-106.1584"))).toBe(true);
    expect(gridCache.get("copper-mountain")).toMatchObject({
      gridId: "BOU",
      forecastZone: "COZ034",
    });

    // The resolved grid is reused on the next run instead of asking /points again.
    fake.requests.length = 0;
    await runCronJob("weather", job, null, () => now);
    expect(fake.requests.some((u) => u.includes("/points/"))).toBe(false);
  });

  it("uses the registry's cached NWS grid when present", async () => {
    const { fake, http } = setup();
    const grid = { gridId: "BOU", gridX: 7, gridY: 8, forecastZone: "COZ031", county: "COC117" };
    const resort: Resort = { ...copper, nws: grid };
    await runCronJob(
      "weather",
      createWeatherJob({ resorts: [resort], http, gridCache: new Map() }),
      null,
    );
    expect(fake.requests.some((u) => u.includes("/points/"))).toBe(false);
    expect(fake.requests).toContain("https://api.weather.gov/alerts/active?zone=COZ031,COC117");
    expect(fake.requests).toContain(
      "https://api.weather.gov/gridpoints/BOU/7,8/forecast/hourly?units=si",
    );
  });

  it("records a failing source without failing the job while the other source works", async () => {
    const { http } = setup({ now, failures: { "api.weather.gov": 503 } });
    const run = await runCronJob(
      "weather",
      createWeatherJob({ resorts: [copper], http, gridCache: new Map() }),
      null,
    );
    expect(run.ok).toBe(true);
    const nws = sourceRuns().find((r) => r.adapter === "nws");
    expect(nws).toMatchObject({ ok: false, counts: { failed: 1 } });
    expect(nws?.error).toContain(
      "copper-mountain: grid lookup failed: GET https://api.weather.gov/points/",
    );
  });

  it("fails the job when nothing came back, as on a blocked network", async () => {
    const { http } = setup({ now, failures: { "https://": 403 } });
    const run = await runCronJob(
      "weather",
      createWeatherJob({ resorts: [copper], http, gridCache: new Map() }),
      null,
    );
    expect(run.ok).toBe(false);
    expect(run.error).toContain("every weather request failed");
  });
});

describe("snotel job", () => {
  it("fetches 30 days for every mapped station and names stations that return nothing", async () => {
    const { fake, http } = setup({ now, missingStations: ["485:CO:SNTL"] });
    const run = await runCronJob(
      "snotel",
      createSnotelJob({ resorts: [copper, abroad], http, now: () => now }),
      null,
      () => now,
    );
    expect(copper.snotelStationIds).toEqual(["415:CO:SNTL", "485:CO:SNTL"]);
    expect(run).toMatchObject({ ok: true, counts: { stations: 2, failed: 1, rows: 31 } });
    expect(fake.requests).toHaveLength(1);
    const url = new URL(fake.requests[0]!);
    expect(url.searchParams.get("beginDate")).toBe("2026-11-02");
    expect(url.searchParams.get("endDate")).toBe("2026-12-02");
    expect(sourceRuns()).toEqual([
      expect.objectContaining({
        adapter: "snotel",
        ok: false,
        error: "1/2 failed: 485:CO:SNTL: no data returned",
        counts: { stations: 2, ok: 1, failed: 1, rows: 31 },
      }),
    ]);
  });

  it("fails the job when every station failed", async () => {
    const { http } = setup({ now, failures: { "wcc.sc.egov.usda.gov": 403 } });
    const run = await runCronJob("snotel", createSnotelJob({ resorts: [copper], http }), null);
    expect(run.ok).toBe(false);
    expect(run.error).toContain("every SNOTEL station failed");
  });
});
