import { getDb, latestRunPerAdapter } from "@firstchair/db";
import { createMigratedTestDatabase, type TestDatabase } from "@firstchair/db/testing";
import { listResorts, RESORTS } from "@firstchair/resorts";
import { createFakeWeatherFetch, type FakeAlert } from "@firstchair/weather/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { GET as cron } from "@/app/api/cron/[job]/route";
import { GET as resortWeather } from "@/app/api/resorts/[slug]/weather/route";
import type { ResortWeatherResponse } from "@/lib/weather/read";

const adminUrl = process.env.TEST_DATABASE_URL;
const now = new Date("2026-12-02T18:20:00Z");

describe.skipIf(!adminUrl)(
  "weather and SNOTEL jobs and read API against Postgres (TEST_DATABASE_URL)",
  { timeout: 30_000 },
  () => {
    let testDb: TestDatabase;
    let alerts: FakeAlert[] = [];
    const fake = createFakeWeatherFetch({ now, alerts: () => alerts });

    beforeAll(async () => {
      testDb = await createMigratedTestDatabase(adminUrl!);
      vi.useFakeTimers({ toFake: ["Date"], now });
      vi.stubEnv("DATABASE_URL", testDb.url);
      vi.stubEnv("CRON_SECRET", "integration-secret");
      vi.stubGlobal("fetch", fake.fetch);
      vi.spyOn(console, "log").mockImplementation(() => {});
      vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterAll(async () => {
      await getDb().$client.end();
      vi.useRealTimers();
      vi.unstubAllEnvs();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
      await testDb?.drop();
    });

    const runJob = async (job: string) => {
      const res = await cron(
        new Request(`http://localhost/api/cron/${job}`, {
          headers: { authorization: "Bearer integration-secret" },
        }),
        { params: Promise.resolve({ job }) },
      );
      return {
        status: res.status,
        body: (await res.json()) as { ok: boolean; counts: Record<string, number> },
      };
    };

    const readWeather = async (slug: string) => {
      const res = await resortWeather(new Request(`http://localhost/api/resorts/${slug}/weather`), {
        params: Promise.resolve({ slug }),
      });
      expect(res.status).toBe(200);
      return (await res.json()) as ResortWeatherResponse;
    };

    const winterStorm: FakeAlert = {
      id: "urn:oid:2.49.0.1.840.0.winter-storm",
      event: "Winter Storm Warning",
      severity: "Moderate",
      headline:
        "Winter Storm Warning issued December 2 at 3:12AM MST until December 3 at 5:00AM MST by NWS Boulder CO",
      expires: "2026-12-03T12:00:00Z",
    };

    it("runs the weather job for every resort and records one adapter_run per source", async () => {
      alerts = [winterStorm];
      const us = listResorts({ country: "US" }).length;
      const { status, body } = await runJob("weather");
      expect(status).toBe(200);
      expect(body).toMatchObject({
        ok: true,
        counts: {
          resorts: RESORTS.length,
          openMeteoRows: RESORTS.length * 3 * 240,
          openMeteoFailed: 0,
          nwsResorts: us,
          nwsAlerts: us,
          nwsFailed: 0,
        },
      });
      const runs = await latestRunPerAdapter(getDb(), "weather");
      expect(runs.map((r) => [r.adapter, r.ok])).toEqual([
        ["nws", true],
        ["open-meteo", true],
      ]);
      // Ten resorts' worth of points per request keeps Open-Meteo to a handful of calls.
      const forecastCalls = fake.requests.filter((u) => u.includes("api.open-meteo.com"));
      expect(forecastCalls.length).toBe(Math.ceil(RESORTS.length / 10));
    });

    it("serves Copper's three points with 240 hourly rows each, summit colder and windier than base", async () => {
      const copper = await readWeather("copper-mountain");
      expect(copper.points.map((p) => [p.point, p.elevationM, p.hourly.length])).toEqual([
        ["base", 2960, 240],
        ["mid", 3357, 240],
        ["summit", 3753, 240],
      ]);
      const [base, mid, summit] = copper.points;
      const mean = (xs: (number | null)[]) =>
        xs.reduce<number>((a, b) => a + (b ?? 0), 0) / xs.length;
      expect(mean(summit!.hourly.map((h) => h.temperatureC))).toBeLessThan(
        mean(base!.hourly.map((h) => h.temperatureC)),
      );
      expect(mean(summit!.hourly.map((h) => h.windSpeedKmh))).toBeGreaterThan(
        mean(base!.hourly.map((h) => h.windSpeedKmh)),
      );
      expect(mid!.source).toBe("derived");

      expect(base!.current).toMatchObject({
        ts: "2026-12-02T18:00:00.000Z",
        isForecast: false,
        source: "open-meteo",
      });
      expect(base!.hourly[0]!.ts).toBe(copper.window.from);
      expect(base!.hourly[239]!.ts).toBe(copper.window.to);
      expect(base!.hourly.filter((h) => h.isForecast)).toHaveLength(71);
      for (const point of copper.points) {
        for (const hour of point.hourly) expect(hour.source).toBe("open-meteo");
      }
      expect(copper.fetchedAt).toBe(now.toISOString());
    });

    it("serves the Summit County winter storm warning and the NWS hourly forecast", async () => {
      const copper = await readWeather("copper-mountain");
      expect(copper.alerts).toEqual([
        expect.objectContaining({
          id: winterStorm.id,
          event: "Winter Storm Warning",
          areaDesc: "Summit County",
          expiresAt: "2026-12-03T12:00:00.000Z",
          source: "nws",
        }),
      ]);
      expect(copper.nwsForecast).toHaveLength(24);
      expect(copper.nwsForecast[0]).toMatchObject({
        temperatureC: -8,
        windSpeedKmh: 15,
        source: "nws",
      });

      const abroad = RESORTS.find((r) => r.country !== "US")!;
      const other = await readWeather(abroad.slug);
      expect(other.alerts).toEqual([]);
      expect(other.points.every((p) => p.hourly.length === 240)).toBe(true);
    });

    it("drops the alert once NWS no longer lists it", async () => {
      alerts = [];
      const { body } = await runJob("weather");
      expect(body).toMatchObject({ ok: true, counts: { nwsAlerts: 0 } });
      expect((await readWeather("copper-mountain")).alerts).toEqual([]);
    });

    it("runs the SNOTEL job and serves 30 days of observations per mapped station", async () => {
      const stationIds = [...new Set(RESORTS.flatMap((r) => r.snotelStationIds ?? []))];
      const { status, body } = await runJob("snotel");
      expect(status).toBe(200);
      expect(body).toMatchObject({
        ok: true,
        counts: { stations: stationIds.length, failed: 0, rows: stationIds.length * 31 },
      });

      const copper = await readWeather("copper-mountain");
      expect(copper.snotel.map((s) => [s.stationId, s.observations.length])).toEqual([
        ["415:CO:SNTL", 31],
        ["485:CO:SNTL", 31],
      ]);
      expect(copper.snotel[0]!.latest).toEqual({
        date: "2026-12-02",
        snowDepthCm: 127,
        sweMm: 254,
        precipAccumMm: 342.9,
        tempMinC: -12.2,
        tempMaxC: -2.2,
        tempAvgC: -7.2,
        source: "snotel",
      });
      const runs = await latestRunPerAdapter(getDb(), "snotel");
      expect(runs.map((r) => [r.adapter, r.ok, r.counts])).toEqual([
        [
          "snotel",
          true,
          {
            stations: stationIds.length,
            ok: stationIds.length,
            failed: 0,
            rows: stationIds.length * 31,
          },
        ],
      ]);
    });
  },
);
