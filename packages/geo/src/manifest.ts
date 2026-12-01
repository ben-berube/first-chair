import { z } from "zod";

/** Blob pathname of the manifest. Overwritten on every publish; everything else is per build. */
export const GEO_MANIFEST_PATH = "geo/manifest.json";

export const GEO_FILES = {
  area: "area.geojson",
  runs: "runs.geojson",
  lifts: "lifts.geojson",
  summary: "summary.json",
} as const;

export type GeoFile = keyof typeof GEO_FILES;

/** `geo/<build>/<slug>/<file>`: the Blob pathname, and the path under the local output directory. */
export function geoPath(build: string, slug: string, file: GeoFile): string {
  return `geo/${build}/${slug}/${GEO_FILES[file]}`;
}

const ResortEntrySchema = z.object({
  build: z.string(),
  skiAreaIds: z.array(z.string()),
  runs: z.number().int(),
  lifts: z.number().int(),
  files: z.object({ area: z.string(), runs: z.string(), lifts: z.string(), summary: z.string() }),
});

export const GeoManifestSchema = z.object({
  version: z.literal(1),
  /** The OpenSkiData build last processed, e.g. 20261201T005514Z. */
  build: z.string(),
  generatedAt: z.string(),
  /** Public Blob store origin the file paths resolve against; null for local output. */
  baseUrl: z.string().nullable(),
  source: z.object({
    builtAt: z.string(),
    osmDataTimestamp: z.string().nullable(),
    downloadedAt: z.string(),
  }),
  attribution: z.string(),
  resorts: z.record(z.string(), ResortEntrySchema),
});

export type GeoManifest = z.infer<typeof GeoManifestSchema>;
export type GeoManifestResort = z.infer<typeof ResortEntrySchema>;

/** URL of one of a resort's files, or undefined when the resort has no geo data yet. */
export function resortGeoUrl(
  manifest: GeoManifest,
  slug: string,
  file: GeoFile,
): string | undefined {
  const entry = manifest.resorts[slug];
  if (!entry) return undefined;
  const path = entry.files[file];
  return manifest.baseUrl ? new URL(path, manifest.baseUrl).toString() : path;
}
