// Writes a made-up week of storm weather into weather_hourly for local development, so the snow timeline has
// something to show without network access to Open-Meteo: a big storm four to five days ago, flurries yesterday, and
// a storm in the forecast, each dropping more snow higher up. The hourly weather job overwrites these rows with real
// data on its next run.
//
//   DATABASE_URL=postgres://... pnpm --filter @firstchair/web weather:seed [--resort <slug>]... [--yes]
//
// Defaults to Copper Mountain. Refuses a database that isn't on localhost unless --yes is given.
import { existsSync } from "node:fs";
import { parseArgs } from "node:util";

import { createDb, upsertWeatherHourly } from "@firstchair/db";
import { getResort } from "@firstchair/resorts";
import { weatherPointsFor } from "@firstchair/weather";
import { syntheticStormSeries } from "@firstchair/weather/testing";

import { weatherHourlyRows } from "../src/lib/weather/rows.ts";

const { values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== "--"),
  options: {
    resort: { type: "string", multiple: true },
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
  }
} finally {
  await db.$client.end();
}
