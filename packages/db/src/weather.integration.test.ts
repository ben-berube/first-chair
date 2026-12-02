import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDb, type Database } from "./client";
import type { NewWeatherAlert, NewWeatherHourly } from "./schema";
import { createMigratedTestDatabase, type TestDatabase } from "./testing";
import {
  activeWeatherAlerts,
  nwsHourlySeries,
  replaceWeatherAlerts,
  snotelObservations,
  upsertNwsHourly,
  upsertSnotelDaily,
  upsertWeatherHourly,
  weatherSeries,
} from "./weather";

const adminUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!adminUrl)("weather tables (TEST_DATABASE_URL)", () => {
  let testDb: TestDatabase;
  let db: Database;

  beforeAll(async () => {
    testDb = await createMigratedTestDatabase(adminUrl!);
    db = createDb(testDb.url, { max: 1 });
  });

  afterAll(async () => {
    await db?.$client.end();
    await testDb?.drop();
  });

  const hour = (h: number) => new Date(Date.UTC(2026, 11, 1, h));

  it("upserts hourly weather and reads a resort's window back by point and time", async () => {
    const rows = (temperatureC: number): NewWeatherHourly[] =>
      (["summit", "base"] as const).flatMap((point) =>
        [0, 1, 2].map((h) => ({
          resortSlug: "eldora",
          point,
          ts: hour(h),
          temperatureC: point === "summit" ? temperatureC - 5 : temperatureC,
          source: "open-meteo",
        })),
      );
    expect(await upsertWeatherHourly(db, rows(-2))).toBe(6);
    await upsertWeatherHourly(db, rows(-4));
    await upsertWeatherHourly(db, [{ ...rows(0)[0]!, resortSlug: "steamboat" }]);

    const series = await weatherSeries(db, "eldora", hour(1), hour(2));
    expect(series.map((r) => [r.point, r.ts.getUTCHours(), r.temperatureC])).toEqual([
      ["base", 1, -4],
      ["base", 2, -4],
      ["summit", 1, -9],
      ["summit", 2, -9],
    ]);
  });

  it("upserts NWS hourly periods on (resort_slug, ts)", async () => {
    const row = (shortForecast: string) => ({
      resortSlug: "eldora",
      ts: hour(3),
      temperatureC: -6,
      shortForecast,
      source: "nws",
    });
    await upsertNwsHourly(db, [row("Snow Likely")]);
    await upsertNwsHourly(db, [row("Heavy Snow")]);
    const stored = await nwsHourlySeries(db, "eldora", hour(0), hour(5));
    expect(stored.map((r) => r.shortForecast)).toEqual(["Heavy Snow"]);
  });

  it("replaces a resort's alerts and hides expired or ended ones", async () => {
    const alert = (alertId: string, extra: Partial<NewWeatherAlert> = {}): NewWeatherAlert => ({
      resortSlug: "copper-mountain",
      alertId,
      event: "Winter Storm Warning",
      sentAt: hour(0),
      expiresAt: hour(12),
      source: "nws",
      ...extra,
    });
    await replaceWeatherAlerts(db, "copper-mountain", [
      alert("a"),
      alert("expired", { expiresAt: hour(1) }),
      alert("ended", { endsAt: hour(1), expiresAt: hour(1) }),
    ]);
    await replaceWeatherAlerts(db, "eldora", [alert("e", { resortSlug: "eldora" })]);

    const active = await activeWeatherAlerts(db, "copper-mountain", hour(2));
    expect(active.map((a) => a.alertId)).toEqual(["a"]);

    await replaceWeatherAlerts(db, "copper-mountain", []);
    expect(await activeWeatherAlerts(db, "copper-mountain", hour(2))).toEqual([]);
    expect(await activeWeatherAlerts(db, "eldora", hour(2))).toHaveLength(1);
  });

  it("upserts SNOTEL days and reads them back by station from a start date", async () => {
    const day = (date: string, snowDepthCm: number) => ({
      stationId: "564:CO:SNTL",
      date,
      snowDepthCm,
    });
    await upsertSnotelDaily(db, [day("2026-11-30", 40), day("2026-12-01", 45)]);
    await upsertSnotelDaily(db, [
      day("2026-12-01", 48),
      { ...day("2026-12-01", 70), stationId: "838:CO:SNTL" },
    ]);

    const rows = await snotelObservations(db, ["564:CO:SNTL", "838:CO:SNTL"], "2026-12-01");
    expect(rows.map((r) => [r.stationId, r.date, r.snowDepthCm])).toEqual([
      ["564:CO:SNTL", "2026-12-01", 48],
      ["838:CO:SNTL", "2026-12-01", 70],
    ]);
    expect(await snotelObservations(db, [], "2026-01-01")).toEqual([]);
  });
});
