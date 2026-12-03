// Writes a made-up week of storm weather into weather_hourly for local development, so the snow timeline has
// something to show without network access to Open-Meteo: a big storm four to five days ago, flurries yesterday, and
// a storm in the forecast, each dropping more snow higher up. Alongside it, a made-up week of SNOTEL depths for the
// resort's stations and, where the resort has a recorded adapter fixture, that recorded snow report, so the
// Conditions panel has every row filled. --alert adds a Winter Storm Warning over the forecast storm for US resorts.
// The weather and status jobs overwrite all of it with real data on their next runs.
//
//   DATABASE_URL=postgres://... pnpm --filter @firstchair/web weather:seed [--resort <slug>]... [--alert] [--yes]
//
// Defaults to Copper Mountain. Refuses a database that isn't on localhost unless --yes is given.
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";

import { getAdapter, hasAdapter } from "@firstchair/adapters";
import { latestFixture, runFixture } from "@firstchair/adapters/fixtures";
import {
  createDb,
  insertStatusSnapshots,
  replaceWeatherAlerts,
  upsertSnotelDaily,
  upsertWeatherHourly,
  type NewSnotelDaily,
} from "@firstchair/db";
import { getResort, type Resort } from "@firstchair/resorts";
import { weatherPointsFor, type NwsAlert } from "@firstchair/weather";
import { SYNTHETIC_STORMS, syntheticStormSeries } from "@firstchair/weather/testing";

import { toSnapshotRows } from "../src/lib/status/snapshots.ts";
import { weatherAlertRows, weatherHourlyRows } from "../src/lib/weather/rows.ts";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const SNOTEL_DAYS = 10;

const { values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== "--"),
  options: {
    resort: { type: "string", multiple: true },
    alert: { type: "boolean", default: false },
    yes: { type: "boolean", default: false },
  },
});

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL must be set");
  process.exit(1);
}
const host = new URL(url).hostname;
if (!["localhost", "127.0.0.1", "::1"].includes(host) && !values.yes) {
  console.error(`refusing to write synthetic weather to ${host}; pass --yes if you mean it`);
  process.exit(1);
}

/** Station depths settling slowly from about a meter, each station a little deeper than the last. */
function snotelRows(resort: Resort, now: Date): NewSnotelDaily[] {
  const day = (offset: number) =>
    new Date(now.getTime() - offset * DAY_MS).toLocaleDateString("en-CA", {
      timeZone: resort.timezone,
    });
  return (resort.snotelStationIds ?? []).flatMap((stationId, i) =>
    Array.from({ length: SNOTEL_DAYS }, (_, offset) => ({
      stationId,
      date: day(offset),
      snowDepthCm: Math.round(100 + 8 * i - 2 * offset),
      sweMm: Math.round(250 + 20 * i - 4 * offset),
      precipAccumMm: null,
      tempMinC: -14,
      tempMaxC: -3,
      tempAvgC: -8,
      fetchedAt: now,
    })),
  );
}

/** A Winter Storm Warning from the synthetic forecast storm's start to six hours past its end. */
function winterStormWarning(now: Date): NwsAlert {
  const hour = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
  const storm = SYNTHETIC_STORMS.at(-1)!;
  const onset = new Date(hour + storm.start * HOUR_MS);
  const ends = new Date(onset.getTime() + (storm.hours + 6) * HOUR_MS);
  return {
    id: `urn:firstchair:synthetic:winter-storm:${onset.toISOString()}`,
    event: "Winter Storm Warning",
    headline: "Winter Storm Warning (synthetic, seeded for local development)",
    severity: "Moderate",
    urgency: "Expected",
    certainty: "Likely",
    areaDesc: "Synthetic",
    description: "Heavy snow expected. Seeded by weather:seed, not issued by the NWS.",
    instruction: null,
    url: null,
    senderName: "Synthetic alert (weather:seed)",
    office: null,
    sentAt: now,
    onsetAt: onset,
    expiresAt: ends,
    endsAt: ends,
  };
}

const slugs = values.resort?.flatMap((s) => s.split(",")) ?? ["copper-mountain"];
const db = createDb(url, { max: 1 });
const now = new Date();
try {
  for (const slug of slugs) {
    const resort = getResort(slug);
    if (!resort) throw new Error(`unknown resort: ${slug}`);
    const points = weatherPointsFor(resort);
    const rows = weatherHourlyRows(slug, syntheticStormSeries({ now, points }), now);
    await upsertWeatherHourly(db, rows);
    const snow = (point: string) =>
      rows
        .filter((r) => r.point === point && !r.isForecast)
        .reduce((sum, r) => sum + (r.snowfallCm ?? 0), 0);
    console.log(
      `${slug}: ${rows.length} rows; past week ${snow("base").toFixed(0)} cm at base, ` +
        `${snow("summit").toFixed(0)} cm at summit (synthetic)`,
    );

    const snotel = snotelRows(resort, now);
    if (snotel.length > 0) {
      await upsertSnotelDaily(db, snotel);
      console.log(`${slug}: ${snotel.length} SNOTEL days (synthetic)`);
    }

    const fixture = hasAdapter(slug) ? latestFixture(slug) : undefined;
    if (fixture) {
      const feed = await runFixture(getAdapter(slug), fixture);
      await insertStatusSnapshots(
        db,
        toSnapshotRows(feed, { fetchedAt: now, timezone: resort.timezone }),
      );
      console.log(`${slug}: status and snow report from the recorded fixture ${fixture}`);
    }

    if (values.alert && resort.country === "US") {
      await replaceWeatherAlerts(db, slug, weatherAlertRows(slug, [winterStormWarning(now)], now));
      console.log(`${slug}: Winter Storm Warning over the forecast storm (synthetic)`);
    }
  }
} finally {
  await db.$client.end();
}
