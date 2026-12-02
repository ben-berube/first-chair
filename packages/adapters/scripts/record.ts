// pnpm adapters:record <slug>
// Saves the adapter's raw upstream response under fixtures/<slug>/<date>.json|html, then runs the
// adapter against it so a broken parser shows up before you write the test.
import { relative } from "node:path";

import { sourceUrls } from "../src/define.ts";
import { recordFixture, runFixture } from "../src/fixtures.ts";
import { ADAPTERS } from "../src/registry.ts";

const slug = process.argv[2];
const known = ADAPTERS.map((a) => a.slug).sort();

if (!slug) {
  console.error("usage: pnpm adapters:record <slug>");
  console.error(`registered adapters: ${known.join(", ") || "(none yet)"}`);
  process.exit(1);
}

const adapter = ADAPTERS.find((a) => a.slug === slug);
if (!adapter) {
  console.error(`no adapter registered for ${slug}. Add it to src/registry.ts first.`);
  console.error(`registered adapters: ${known.join(", ") || "(none yet)"}`);
  process.exit(1);
}

try {
  const { path, bytes } = await recordFixture(adapter);
  for (const url of Object.values(adapter.source ? sourceUrls(adapter.source) : {})) {
    console.log(`recorded ${url}`);
  }
  console.log(`  -> ${relative(process.cwd(), path)} (${bytes} bytes)`);
  const result = await runFixture(adapter, path);
  console.log(
    `parsed ${result.lifts.length} lifts, ${result.trails.length} trails, ${result.snow ? "a" : "no"} snow report`,
  );
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
