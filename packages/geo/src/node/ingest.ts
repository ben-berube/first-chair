import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { RegistrySchema, type Resort } from "@firstchair/resorts/schema";
import { format, resolveConfig } from "prettier";
import { OPENSKIDATA_ATTRIBUTION } from "../attribution.ts";
import {
  DOWNHILL_USES,
  createRouter,
  keepRun,
  slimLift,
  slimRun,
  slimSkiArea,
  type UseFilter,
} from "../filter.ts";
import { featureCollection, type Feature } from "../geojson.ts";
import {
  GEO_FILES,
  GEO_MANIFEST_PATH,
  geoPath,
  type GeoFile,
  type GeoManifest,
  GeoManifestSchema,
} from "../manifest.ts";
import { indexSkiAreas, matchResorts, sharedSkiAreas, type ResortMatch } from "../match.ts";
import type { LiftFeature, RunFeature, SkiAreaFeature } from "../openskidata/types.ts";
import { buildIdOf, type OpenSkiDataMetadata } from "../openskidata/source.ts";
import { registryRef, replaceOpenSkiData } from "../registry.ts";
import { decideIngest, type IngestDecision } from "../schedule.ts";
import { summarizeResort } from "../summary.ts";
import { mapLimit, readPublishedManifest, uploadFile } from "./blob.ts";
import {
  buildFiles,
  downloadBuild,
  fetchMetadata,
  readCachedMetadata,
  readCacheState,
} from "./download.ts";
import { streamGzipFeatures } from "./feature-stream.ts";

export type IngestOptions = {
  /** Limit matching and output to these slugs. Default: every resort in the registry. */
  slugs?: string[];
  uses?: UseFilter;
  force?: boolean;
  /** Use the cached download without fetching metadata.json. */
  offline?: boolean;
  /** Decide whether there is work to do, then stop. */
  check?: boolean;
  writeRegistry?: boolean;
  rematch?: boolean;
  registryPath: string;
  outDir: string;
  cacheDir: string;
  /** Vercel Blob read/write token. With it, the manifest check and output use Blob. */
  blobToken?: string;
  log?: (msg: string) => void;
};

export type IngestResult = {
  build: string;
  decision: IngestDecision;
  matches?: ResortMatch[];
  registryChanged?: boolean;
  published?: boolean;
};

const CONTENT_TYPES: Record<GeoFile, string> = {
  area: "application/geo+json",
  runs: "application/geo+json",
  lifts: "application/geo+json",
  summary: "application/json",
};

const LOCAL_MANIFEST = "manifest.json";

function append<T>(map: Map<string, T[]>, key: string, value: T) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

async function readLocalManifest(outDir: string): Promise<GeoManifest | undefined> {
  try {
    return GeoManifestSchema.parse(
      JSON.parse(await readFile(join(outDir, LOCAL_MANIFEST), "utf8")),
    );
  } catch {
    return undefined;
  }
}

/** The manifest's build when it already covers every requested resort at that build. */
function coveredBuild(manifest: GeoManifest | undefined, slugs?: string[]): string | undefined {
  if (!manifest) return undefined;
  if (!slugs) return manifest.build;
  const builds = new Set(slugs.map((s) => manifest.resorts[s]?.build));
  return builds.size === 1 ? [...builds][0] : undefined;
}

function reportMatches(matches: ResortMatch[], total: number, log: (msg: string) => void) {
  const matched = matches.filter((m) => m.method !== "unmatched");
  const pct = ((matched.length / matches.length) * 100).toFixed(1);
  log(`Matched ${matched.length}/${matches.length} resorts (${pct}%) of ${total} in the registry.`);
  const byMethod = new Map<string, number>();
  for (const m of matches) byMethod.set(m.method, (byMethod.get(m.method) ?? 0) + 1);
  log(`  by method: ${[...byMethod].map(([k, v]) => `${k} ${v}`).join(", ")}`);
  for (const m of matches.filter((x) => x.method === "anchor")) {
    log(
      `  ${m.slug}: matched by location only -> ${m.areas.map((a) => a.name ?? a.id).join(", ")}`,
    );
  }
  const unmatched = matches.filter((m) => m.method === "unmatched");
  if (unmatched.length > 0) {
    log("Unmatched (add openSkiData.osmIds, wikidataId, or skiAreaIds by hand):");
    for (const m of unmatched) {
      const near = m.nearest.map((n) => `${n.name ?? "(unnamed)"} ${n.id} ${n.distanceKm} km`);
      log(`  ${m.slug}: nearest ${near.join("; ") || "none within 50 km"}`);
    }
  }
  const shared = sharedSkiAreas(matches);
  for (const [id, slugs] of shared) log(`  shared ski area ${id}: ${slugs.join(", ")}`);
}

async function updateRegistry(
  registryPath: string,
  resorts: readonly Resort[],
  matches: ResortMatch[],
): Promise<boolean> {
  const original = await readFile(registryPath, "utf8");
  let text = original;
  const bySlug = new Map(resorts.map((r) => [r.slug, r]));
  for (const m of matches) {
    const resort = bySlug.get(m.slug);
    const ref = resort && registryRef(resort.openSkiData, m);
    if (ref) text = replaceOpenSkiData(text, m.slug, ref);
  }
  if (text === original) return false;
  RegistrySchema.parse(JSON.parse(text));
  const config = (await resolveConfig(registryPath)) ?? {};
  text = await format(text, { ...config, filepath: registryPath });
  if (text === original) return false;
  await writeFile(registryPath, text);
  return true;
}

export async function runIngest(options: IngestOptions): Promise<IngestResult> {
  const log = options.log ?? console.log;
  const uses = options.uses ?? DOWNHILL_USES;
  const now = new Date();

  const metadata: OpenSkiDataMetadata = options.offline
    ? await readCachedMetadata(options.cacheDir)
    : await fetchMetadata();
  const build = buildIdOf(metadata);

  const published = options.blobToken
    ? await readPublishedManifest(options.blobToken)
    : await readLocalManifest(options.outDir);
  const cache = await readCacheState(options.cacheDir);
  const lastDownloadAt = [cache.lastDownloadAt, published?.source.downloadedAt]
    .filter((d): d is string => !!d)
    .sort()
    .at(-1);
  const decision = decideIngest({
    build,
    publishedBuild: coveredBuild(published, options.slugs),
    cachedBuild: cache.build,
    lastDownloadAt,
    now,
    force: options.force,
  });
  log(
    `OpenSkiData build ${build} (finished ${metadata.run.finishedAt}): ${decision.kind}, ${decision.reason}`,
  );
  if (options.check || decision.kind === "up-to-date" || decision.kind === "throttled") {
    if (decision.kind === "throttled")
      log(`Next download allowed after ${decision.nextAllowedAt}.`);
    return { build, decision };
  }

  const files =
    decision.kind === "use-cache"
      ? buildFiles(options.cacheDir, build)
      : await downloadBuild({ cacheDir: options.cacheDir, build, metadata, log });
  const downloadedAt =
    decision.kind === "download" ? now.toISOString() : (cache.lastDownloadAt ?? now.toISOString());

  const registry = RegistrySchema.parse(JSON.parse(await readFile(options.registryPath, "utf8")));
  const targets = options.slugs
    ? options.slugs.map((slug) => {
        const r = registry.resorts.find((x) => x.slug === slug);
        if (!r) throw new Error(`unknown resort slug: ${slug}`);
        return r;
      })
    : registry.resorts;

  const skiAreas = new Map<string, SkiAreaFeature>();
  for await (const f of streamGzipFeatures<SkiAreaFeature>(files.skiAreas)) {
    skiAreas.set(f.properties.id, f);
  }
  log(`Read ${skiAreas.size} ski areas.`);
  const matches = matchResorts(targets, indexSkiAreas(skiAreas.values()), {
    rematch: options.rematch,
  });
  reportMatches(matches, registry.resorts.length, log);

  const registryChanged =
    options.writeRegistry !== false &&
    (await updateRegistry(options.registryPath, registry.resorts, matches));
  if (registryChanged) log(`Updated openSkiData ids in ${options.registryPath}.`);

  const route = createRouter(matches, skiAreas);
  const runs = new Map<string, Feature<unknown>[]>();
  const lifts = new Map<string, Feature<unknown>[]>();
  let started = Date.now();
  let seen = 0;
  for await (const f of streamGzipFeatures<RunFeature>(files.runs)) {
    seen++;
    if (!keepRun(f.properties, uses)) continue;
    const slugs = route(f);
    if (slugs.length === 0) continue;
    const slim = slimRun(f);
    for (const s of slugs) append(runs, s, slim);
  }
  log(`Filtered ${seen} runs in ${((Date.now() - started) / 1000).toFixed(1)}s.`);
  started = Date.now();
  seen = 0;
  for await (const f of streamGzipFeatures<LiftFeature>(files.lifts)) {
    seen++;
    const slugs = route(f);
    if (slugs.length === 0) continue;
    const slim = slimLift(f);
    for (const s of slugs) append(lifts, s, slim);
  }
  log(`Filtered ${seen} lifts in ${((Date.now() - started) / 1000).toFixed(1)}s.`);

  const outputs = new Map<string, Record<GeoFile, string>>();
  const entries: GeoManifest["resorts"] = {};
  for (const m of matches) {
    if (m.method === "unmatched") continue;
    const areaFeatures = m.areas.flatMap((a) => {
      const f = skiAreas.get(a.id);
      return f ? [slimSkiArea(f)] : [];
    });
    const resortRuns = (runs.get(m.slug) ?? []) as RunFeature[];
    const resortLifts = (lifts.get(m.slug) ?? []) as LiftFeature[];
    const summary = summarizeResort({
      slug: m.slug,
      build,
      skiAreas: areaFeatures,
      runs: resortRuns,
      lifts: resortLifts,
    });
    const bodies: Record<GeoFile, string> = {
      area: JSON.stringify(featureCollection(areaFeatures)),
      runs: JSON.stringify(featureCollection(resortRuns)),
      lifts: JSON.stringify(featureCollection(resortLifts)),
      summary: `${JSON.stringify(summary, null, 2)}\n`,
    };
    outputs.set(m.slug, bodies);
    const dir = join(options.outDir, "resorts", m.slug);
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    for (const file of Object.keys(GEO_FILES) as GeoFile[]) {
      await writeFile(join(dir, GEO_FILES[file]), bodies[file]);
    }
    entries[m.slug] = {
      build,
      skiAreaIds: m.areas.map((a) => a.id).sort(),
      runs: resortRuns.length,
      lifts: resortLifts.length,
      files: {
        area: geoPath(build, m.slug, "area"),
        runs: geoPath(build, m.slug, "runs"),
        lifts: geoPath(build, m.slug, "lifts"),
        summary: geoPath(build, m.slug, "summary"),
      },
    };
    log(
      `  ${m.slug}: ${resortRuns.length} runs, ${resortLifts.length} lifts, vertical ${summary.elevation.vertical ?? "?"} m`,
    );
  }

  const known = new Set(registry.resorts.map((r) => r.slug));
  const manifestFor = (previous: GeoManifest | undefined, baseUrl: string | null): GeoManifest => ({
    version: 1,
    build,
    generatedAt: now.toISOString(),
    baseUrl,
    source: {
      builtAt: metadata.run.finishedAt,
      osmDataTimestamp: metadata.source?.openStreetMap?.dataTimestamp ?? null,
      downloadedAt,
    },
    attribution: OPENSKIDATA_ATTRIBUTION.text,
    resorts: Object.fromEntries(
      Object.entries({ ...previous?.resorts, ...entries })
        .filter(([slug]) => known.has(slug))
        .sort(([a], [b]) => a.localeCompare(b)),
    ),
  });

  const localManifest = manifestFor(await readLocalManifest(options.outDir), null);
  await mkdir(dirname(join(options.outDir, LOCAL_MANIFEST)), { recursive: true });
  await writeFile(
    join(options.outDir, LOCAL_MANIFEST),
    `${JSON.stringify(localManifest, null, 2)}\n`,
  );
  log(`Wrote ${outputs.size} resorts to ${join(options.outDir, "resorts")}.`);

  let didPublish = false;
  if (options.blobToken) {
    const token = options.blobToken;
    const uploads = [...outputs].flatMap(([slug, bodies]) =>
      (Object.keys(GEO_FILES) as GeoFile[]).map((file) => ({ slug, file, body: bodies[file] })),
    );
    const origins = await mapLimit(uploads, 8, (u) =>
      uploadFile(token, geoPath(build, u.slug, u.file), u.body, CONTENT_TYPES[u.file]),
    );
    const manifest = manifestFor(published, origins[0] ?? published?.baseUrl ?? null);
    await uploadFile(token, GEO_MANIFEST_PATH, JSON.stringify(manifest), CONTENT_TYPES.summary);
    didPublish = true;
    log(`Published ${uploads.length} files and ${GEO_MANIFEST_PATH} to Vercel Blob.`);
  }

  return { build, decision, matches, registryChanged, published: didPublish };
}
