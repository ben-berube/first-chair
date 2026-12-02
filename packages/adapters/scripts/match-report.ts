// pnpm match:report [slug] [options]
// Matches a resort's feed names to its OpenSkiData lifts and runs and prints what matched, what
// didn't, and the nearest OpenSkiData names for each miss. Without a slug, prints coverage for
// every registered adapter.
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

import {
  featureIndex,
  GeoManifestSchema,
  matchCoverage,
  matchStatus,
  nearestNames,
  resortGeoUrl,
  unclaimedFeatures,
  type FeatureMatch,
  type FeatureSnapshot,
  type FeedKind,
  type MatchCoverage,
} from "@firstchair/geo";

import type { ResortAdapter } from "../src/define.ts";
import {
  latestFixture,
  readFeatureFixture,
  runFixture,
  writeFeatureFixture,
} from "../src/fixtures.ts";
import { http } from "../src/http.ts";
import { overridesFor } from "../src/overrides.ts";
import { ADAPTERS } from "../src/registry.ts";
import type { StatusResult } from "../src/schema.ts";

const USAGE = `Usage: pnpm match:report [slug] [options]

  --live            Fetch the resort's feed instead of reading its latest fixture.
  --manifest <url>  Read OpenSkiData from a published geo manifest. Default: $GEO_MANIFEST_URL.
  --data <dir>      Read OpenSkiData from a local ingest's output. Default: packages/geo/data.
  --save            Write the OpenSkiData lifts and runs used to fixtures/<slug>/openskidata.json.

Without --manifest, OpenSkiData comes from --data when it holds the resort, and otherwise from
the committed fixtures/<slug>/openskidata.json.`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    live: { type: "boolean", default: false },
    manifest: { type: "string" },
    data: { type: "string" },
    save: { type: "boolean", default: false },
    help: { type: "boolean", short: "h", default: false },
  },
});

if (values.help) {
  console.log(USAGE);
  process.exit(0);
}

const cwd = process.env.INIT_CWD ?? process.cwd();
const dataDir = values.data ?? fileURLToPath(new URL("../../geo/data", import.meta.url));
const manifestUrl = values.manifest ?? process.env.GEO_MANIFEST_URL?.trim() ?? undefined;

type Features = { snapshot: FeatureSnapshot; from: string };

async function getJson(url: string): Promise<unknown> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

async function fromManifest(url: string, slug: string): Promise<Features | null> {
  const manifest = GeoManifestSchema.parse(await getJson(url));
  const file = (layer: "lifts" | "runs") => {
    const path = resortGeoUrl(manifest, slug, layer);
    return path ? getJson(new URL(path, url).toString()) : Promise.resolve(null);
  };
  const entry = manifest.resorts[slug];
  if (!entry) return null;
  const [lifts, runs] = await Promise.all([file("lifts"), file("runs")]);
  const index = featureIndex({ lifts, runs } as Parameters<typeof featureIndex>[0]);
  return {
    snapshot: { build: entry.build, attribution: manifest.attribution, ...index },
    from: url,
  };
}

function fromDataDir(dir: string, slug: string): Features | null {
  const folder = join(dir, "resorts", slug);
  const read = (name: string) => JSON.parse(readFileSync(join(folder, name), "utf8"));
  if (!existsSync(join(folder, "lifts.geojson"))) return null;
  const manifest = GeoManifestSchema.parse(read("../../manifest.json"));
  const index = featureIndex({ lifts: read("lifts.geojson"), runs: read("runs.geojson") });
  return {
    snapshot: {
      build: manifest.resorts[slug]?.build ?? manifest.build,
      attribution: manifest.attribution,
      ...index,
    },
    from: relative(cwd, folder) || folder,
  };
}

async function loadFeatures(slug: string): Promise<Features | null> {
  if (manifestUrl) return fromManifest(manifestUrl, slug);
  const local = fromDataDir(dataDir, slug);
  if (local) return local;
  const fixture = readFeatureFixture(slug);
  return fixture ? { snapshot: fixture, from: `fixtures/${slug}/openskidata.json` } : null;
}

async function loadStatus(adapter: ResortAdapter): Promise<{ result: StatusResult; from: string }> {
  if (values.live) {
    const result = await adapter.fetchStatus({
      now: () => new Date(),
      fetchJson: http.fetchJson,
      fetchHtml: http.fetchHtml,
    });
    return { result, from: "live feed" };
  }
  const path = latestFixture(adapter.slug);
  if (!path) throw new Error(`${adapter.slug} has no fixture; record one or pass --live`);
  return { result: await runFixture(adapter, path), from: relative(cwd, path) };
}

const pct = (c: MatchCoverage) => `${Math.floor(c.ratio * 100)}%`;
const coverageLine = (c: MatchCoverage) => {
  const methods = (["exact", "fuzzy", "override"] as const)
    .filter((m) => c.byMethod[m] > 0)
    .map((m) => `${c.byMethod[m]} ${m}`);
  return `${c.matched}/${c.total} matched (${pct(c)})${methods.length ? `: ${methods.join(", ")}` : ""}`;
};

function describe(m: FeatureMatch): string {
  const ids =
    m.featureIds.length > 3
      ? `${m.featureIds.slice(0, 3).join(", ")} +${m.featureIds.length - 3}`
      : m.featureIds.join(", ");
  switch (m.method) {
    case "exact":
      return `${m.name} -> ${ids}`;
    case "fuzzy":
      return `${m.name} -> "${m.featureName}" (${m.score}) ${ids}`;
    case "override":
      return `${m.name} -> ${ids || "no feature (override)"}`;
    case "none":
      return m.name;
    default: {
      const never: never = m.method;
      return never;
    }
  }
}

async function report(adapter: ResortAdapter): Promise<void> {
  const features = await loadFeatures(adapter.slug);
  const status = await loadStatus(adapter);
  if (!features) {
    console.log(`${adapter.slug}: no OpenSkiData lifts or runs found. Run the geo ingest first.`);
    return;
  }
  const { snapshot } = features;
  if (values.save)
    console.log(`saved ${relative(cwd, writeFeatureFixture(adapter.slug, snapshot))}`);
  const matches = matchStatus(status.result, snapshot, overridesFor(adapter.slug));

  console.log(`${adapter.slug}`);
  console.log(`  feed: ${status.from}`);
  console.log(`  OpenSkiData: build ${snapshot.build} from ${features.from}`);
  for (const kind of ["lifts", "trails"] as const) {
    console.log(`  ${kind.padEnd(6)} ${coverageLine(matchCoverage(matches[kind]))}`);
  }

  for (const kind of ["lifts", "trails"] as const) {
    const list = matches[kind];
    const misses = list.filter((m) => m.featureIds.length === 0);
    console.log(`\nUnmatched ${kind} (${misses.length})`);
    for (const m of misses) {
      const near = nearestNames(m.name, snapshot[kind])
        .map((c) => `${c.name} (${c.score}) ${c.featureIds[0]}`)
        .join("; ");
      const why = m.method === "override" ? "no feature (override)" : `nearest: ${near || "none"}`;
      console.log(`  ✗ ${m.name}  [${m.sourceId}]  ${why}`);
    }
    const stale = list.filter((m) => m.staleOverride);
    if (stale.length) {
      console.log(`\nStale ${kind} overrides: ids no longer in build ${snapshot.build}`);
      for (const m of stale)
        console.log(`  ! ${m.name}  [${m.sourceId}]  ${m.staleOverride!.join(", ")}`);
    }
    console.log(`\nMatched ${kind} (${list.length - misses.length})`);
    for (const m of list) {
      if (m.featureIds.length > 0) console.log(`  ✓ ${m.method.padEnd(8)} ${describe(m)}`);
    }
    const unclaimed = unclaimedFeatures(snapshot[kind], list);
    console.log(
      `\nOpenSkiData ${kind === "lifts" ? "lifts" : "runs"} nothing matched (${unclaimed.length})`,
    );
    for (const f of unclaimed) console.log(`  · ${f.name}  ${f.id}`);
  }
}

async function summary(): Promise<void> {
  console.log(`${"resort".padEnd(20)} ${"lifts".padEnd(16)} ${"trails".padEnd(16)} OpenSkiData`);
  for (const adapter of [...ADAPTERS].sort((a, b) => a.slug.localeCompare(b.slug))) {
    const features = await loadFeatures(adapter.slug);
    if (!features) {
      console.log(`${adapter.slug.padEnd(20)} no OpenSkiData lifts or runs found`);
      continue;
    }
    const { result } = await loadStatus(adapter);
    const matches = matchStatus(result, features.snapshot, overridesFor(adapter.slug));
    const cell = (kind: FeedKind) => {
      const c = matchCoverage(matches[kind]);
      return `${c.matched}/${c.total} ${pct(c)}`.padEnd(16);
    };
    console.log(`${adapter.slug.padEnd(20)} ${cell("lifts")} ${cell("trails")} ${features.from}`);
  }
}

const slug = positionals[0];
try {
  if (!slug) {
    await summary();
  } else {
    const adapter = ADAPTERS.find((a) => a.slug === slug);
    if (!adapter) {
      console.error(`no adapter registered for ${slug}`);
      console.error(
        `registered adapters: ${ADAPTERS.map((a) => a.slug)
          .sort()
          .join(", ")}`,
      );
      process.exit(1);
    }
    await report(adapter);
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
