import { getAdapter } from "@firstchair/adapters";
import { latestFixture, runFixture } from "@firstchair/adapters/fixtures";
import {
  getDb,
  insertStatusSnapshots,
  replaceWeatherAlerts,
  upsertSnotelDaily,
  upsertWeatherHourly,
} from "@firstchair/db";
import { createMigratedTestDatabase, type TestDatabase } from "@firstchair/db/testing";
import { getResort } from "@firstchair/resorts";
import { weatherPointsFor, type NwsAlert } from "@firstchair/weather";
import { syntheticStormSeries } from "@firstchair/weather/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { GET as conditions } from "@/app/api/resorts/[slug]/conditions/route";
import { ConditionsSchema } from "@/lib/conditions/schema";
import { toSnapshotRows } from "@/lib/status/snapshots";
import { weatherAlertRows, weatherHourlyRows } from "@/lib/weather/rows";

const adminUrl = process.env.TEST_DATABASE_URL;
/** The day Copper's feed fixture was recorded, 11:20 in Denver. Its newest report is from 5:00 that morning. */
const now = new Date("2026-12-02T18:20:00Z");
const IN = 2.54;

const winterStorm: NwsAlert = {
  id: "urn:oid:2.49.0.1.840.0.winter-storm",
  event: "Winter Storm Warning",
  headline: "Winter Storm Warning issued December 2 at 3:12AM MST by NWS Boulder CO",
  severity: "Moderate",
  urgency: "Expected",
  certainty: "Likely",
  areaDesc: "Gore and Park Ranges",
  description: "Heavy snow expected.",
  instruction: null,
  url: "https://api.weather.gov/alerts/urn:oid:2.49.0.1.840.0.winter-storm",
  senderName: "NWS Boulder CO",
  office: "BOU",
  sentAt: new Date("2026-12-02T10:12:00Z"),
  onsetAt: new Date("2026-12-03T00:00:00Z"),
  expiresAt: new Date("2026-12-03T12:00:00Z"),
  endsAt: new Date("2026-12-03T12:00:00Z"),
};

describe.skipIf(!adminUrl)(
  "conditions API against Postgres (TEST_DATABASE_URL)",
  { timeout: 30_000 },
  () => {
    let testDb: TestDatabase;

    beforeAll(async () => {
      testDb = await createMigratedTestDatabase(adminUrl!);
      vi.useFakeTimers({ toFake: ["Date"], now });
      vi.stubEnv("DATABASE_URL", testDb.url);
      vi.spyOn(console, "error").mockImplementation(() => {});

      const copper = getResort("copper-mountain")!;
      const db = getDb();
      const feed = await runFixture(getAdapter(copper.slug), latestFixture(copper.slug)!);
      await insertStatusSnapshots(
        db,
        toSnapshotRows(feed, { fetchedAt: now, timezone: copper.timezone }),
      );
      const series = syntheticStormSeries({ now, points: weatherPointsFor(copper) });
      await upsertWeatherHourly(db, weatherHourlyRows(copper.slug, series, now));
      await upsertSnotelDaily(db, [
        {
          stationId: "415:CO:SNTL",
          date: "2026-12-01",
          snowDepthCm: 50.8,
          sweMm: 110,
          precipAccumMm: null,
          tempMinC: -14,
          tempMaxC: -3,
          tempAvgC: -8,
          fetchedAt: now,
        },
      ]);
      await replaceWeatherAlerts(
        db,
        copper.slug,
        weatherAlertRows(copper.slug, [winterStorm], now),
      );
    });

    afterAll(async () => {
      await getDb().$client.end();
      vi.useRealTimers();
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
      await testDb?.drop();
    });

    const read = async (slug: string) => {
      const res = await conditions(new Request(`http://localhost/api/resorts/${slug}/conditions`), {
        params: Promise.resolve({ slug }),
      });
      expect(res.status).toBe(200);
      return ConditionsSchema.parse(await res.json());
    };

    it("serves Copper's recorded snow report numbers, each labeled with its source", async () => {
      const copper = await read("copper-mountain");
      expect(copper.report).toMatchObject({
        status: "reported",
        observedAt: "2026-12-01T12:00:00.000Z",
      });
      const report = (inches: number) => ({
        // Adapters keep a tenth of a centimeter, which still reads back as whole inches.
        value: expect.closeTo(inches * IN, 1),
        source: "resort-report",
        at: "2026-12-01T12:00:00.000Z",
        estimate: false,
      });
      expect(copper.newSnow.h24.report).toEqual(report(0));
      expect(copper.newSnow.h48.report).toEqual(report(0));
      expect(copper.newSnow.d7.report).toEqual(report(9));
      expect(copper.baseDepth.report).toEqual(report(18));
      expect(copper.seasonTotal).toEqual(report(23));
    });

    it("adds the model, SNOTEL, the forecast storm, and the NWS warning", async () => {
      const copper = await read("copper-mountain");
      expect(copper.newSnow.d7.model).toMatchObject({ source: "open-meteo", estimate: true });
      expect(copper.baseDepth.snotel).toEqual({
        value: 50.8,
        source: "snotel",
        at: "2026-12-01",
        estimate: false,
        stationId: "415:CO:SNTL",
      });
      expect(
        copper.elevations.map((e) => [e.point, e.temperature?.source, e.wind?.source]),
      ).toEqual([
        ["base", "open-meteo", "open-meteo"],
        ["summit", "open-meteo", "open-meteo"],
      ]);
      expect(copper.nextStorm).toMatchObject({
        kind: "storm",
        startsAt: "2026-12-03T14:00:00.000Z",
      });
      expect(copper.alerts).toEqual({
        supported: true,
        items: [
          expect.objectContaining({
            event: "Winter Storm Warning",
            kind: "winter",
            senderName: "NWS Boulder CO",
            officeUrl: "https://www.weather.gov/bou/",
          }),
        ],
      });
      expect(copper.snowfall.days).toHaveLength(10);
    });

    it("gives a resort with no data a complete, valid document", async () => {
      const steamboat = await read("steamboat");
      expect(steamboat.report.status).toBe("no-report");
      expect(steamboat.nextStorm).toEqual({ kind: "unknown" });
    });
  },
);
