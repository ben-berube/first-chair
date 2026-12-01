import { z } from "zod";

export const OPENSKIDATA_METADATA_URL = "https://tiles.openskimap.org/metadata.json";
export const OPENSKIDATA_GEOJSON_URL = "https://tiles.openskimap.org/geojson/";

export const OPENSKIDATA_FILES = {
  skiAreas: "ski_areas.geojson.gz",
  runs: "runs.geojson.gz",
  lifts: "lifts.geojson.gz",
} as const;

export type OpenSkiDataFile = keyof typeof OPENSKIDATA_FILES;

export const USER_AGENT =
  "FirstChair OpenSkiData ingest (+https://github.com/ben-berube/first-chair)";

export const OpenSkiDataMetadataSchema = z.looseObject({
  formatVersion: z.string(),
  source: z
    .looseObject({
      openStreetMap: z.looseObject({ dataTimestamp: z.string() }).partial().optional(),
    })
    .optional(),
  run: z.looseObject({ finishedAt: z.string() }),
  counts: z.looseObject({ runs: z.number(), lifts: z.number() }).partial().optional(),
});

export type OpenSkiDataMetadata = z.infer<typeof OpenSkiDataMetadataSchema>;

/** Compact UTC build id from the build's finish time: 2026-12-01T00:55:14.225Z -> 20261201T005514Z. */
export function buildIdOf(metadata: OpenSkiDataMetadata): string {
  const finished = new Date(metadata.run.finishedAt);
  if (Number.isNaN(finished.getTime())) {
    throw new Error(`metadata.json has an invalid run.finishedAt: ${metadata.run.finishedAt}`);
  }
  return finished
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z")
    .replace(/[-:]/g, "");
}
