// One-off: resolve each US resort's NWS forecast grid and alert zones from api.weather.gov/points
// and cache them as `nws` in packages/resorts/data/resorts.json, so the hourly weather job skips the
// lookup.
//
//   pnpm --filter @firstchair/weather nws:resolve [--resort <slug>]... [--force]
//
// Resorts that already have `nws` are skipped unless --force.
import { parseArgs } from "node:util";

import { createWeatherHttp } from "../src/http.ts";
import { resolveNwsGrid } from "../src/nws.ts";
import { usResorts, writeRegistryFields } from "./registry-file.ts";

const { values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== "--"),
  options: {
    resort: { type: "string", multiple: true },
    force: { type: "boolean", default: false },
  },
});

const resorts = (await usResorts(values.resort?.flatMap((s) => s.split(",")))).filter(
  (r) => values.force || !r.nws,
);
const http = createWeatherHttp({ contact: process.env.WEATHER_CONTACT });

const edits = [];
let failed = 0;
for (const resort of resorts) {
  const [lng, lat] = resort.center;
  try {
    const grid = await resolveNwsGrid(http, lat, lng);
    console.log(
      `${resort.slug}: ${grid.gridId} ${grid.gridX},${grid.gridY} zone ${grid.forecastZone} county ${grid.county}`,
    );
    edits.push({ slug: resort.slug, key: "nws", value: grid });
  } catch (err) {
    failed++;
    console.error(`${resort.slug}: ${err instanceof Error ? err.message : err}`);
  }
}

const changed = await writeRegistryFields(edits);
console.log(`${changed ? `updated ${edits.length}` : "no changes to"} resorts; ${failed} failed`);
process.exit(failed ? 1 : 0);
