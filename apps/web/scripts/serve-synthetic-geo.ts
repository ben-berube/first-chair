// Serves a Copper-sized synthetic geo build, for timing the day planner where OpenSkiData can't be reached:
//
//   pnpm --filter @firstchair/web geo:synthetic
//   NEXT_PUBLIC_GEO_MANIFEST_URL=http://localhost:4100/manifest.json pnpm --filter @firstchair/web build
//
// Only Copper has geometry in it; every other resort's plan answers 503.
import { createServer } from "node:http";

import { copperGeoFixture } from "../src/lib/plan/testing";

const port = Number(process.env.PORT ?? 4100);
const fixture = copperGeoFixture();

createServer((req, res) => {
  const path = new URL(req.url ?? "/", "http://localhost").pathname.replace(/^\//, "");
  const body = path === "manifest.json" ? fixture.manifest : fixture.files.get(path);
  res.writeHead(body ? 200 : 404, { "content-type": "application/json" });
  res.end(body ? JSON.stringify(body) : '{"error":"not found"}');
}).listen(port, () => {
  console.log(
    `${fixture.copper.lifts.length} lifts and ${fixture.copper.runs.length} runs at http://localhost:${port}/manifest.json`,
  );
});
