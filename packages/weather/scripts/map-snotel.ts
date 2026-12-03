// One-off: find the one to three nearest SNOTEL stations for each US resort and write their
// triplets to snotelStationIds in packages/resorts/data/resorts.json.
//
//   pnpm --filter @firstchair/weather snotel:map [--resort <slug>]... [--check]
//
// --check compares the registry with what the AWDB station list suggests and exits non-zero on any
// difference, without writing.
import { parseArgs } from "node:util";

import { createWeatherHttp } from "../src/http.ts";
import { fetchSnotelStations, nearestSnotelStations, SNOTEL_MATCH } from "../src/snotel.ts";
import { usResorts, writeRegistryFields } from "./registry-file.ts";

const { values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== "--"),
  options: {
    resort: { type: "string", multiple: true },
    check: { type: "boolean", default: false },
  },
});

const resorts = await usResorts(values.resort?.flatMap((s) => s.split(",")));
const stations = await fetchSnotelStations(
  createWeatherHttp({ contact: process.env.WEATHER_CONTACT }),
);
console.log(
  `${stations.length} active SNOTEL stations; matching within ${SNOTEL_MATCH.maxKm} km and ` +
    `±${SNOTEL_MATCH.elevationSlackM} m of each resort's base-to-summit span`,
);

const edits: { slug: string; key: string; value: string[] }[] = [];
let differences = 0;
for (const resort of resorts) {
  const nearby = nearestSnotelStations(resort, stations);
  const ids = nearby.map((s) => s.triplet);
  const current = resort.snotelStationIds ?? [];
  const same = ids.length === current.length && ids.every((id, i) => id === current[i]);
  const summary = nearby.map((s) => `${s.name} ${s.triplet} ${s.distanceKm} km ${s.elevationM} m`);
  console.log(`${same ? " " : "*"} ${resort.slug}: ${summary.join("; ") || "none"}`);
  if (!same) {
    differences++;
    if (current.length) console.log(`    registry has ${current.join(", ")}`);
    edits.push({ slug: resort.slug, key: "snotelStationIds", value: ids });
  }
}

if (values.check) {
  console.log(differences ? `${differences} resorts differ` : "registry matches");
  process.exit(differences ? 1 : 0);
}
const changed = await writeRegistryFields(edits);
console.log(changed ? `updated ${edits.length} resorts` : "registry unchanged");
