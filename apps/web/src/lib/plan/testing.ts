import { readFeatureFixture } from "@firstchair/adapters/fixtures";
import { geoPath, type GeoManifest } from "@firstchair/geo";
import { syntheticCopper, type SyntheticResort } from "@firstchair/planner/testing";

const SLUG = "copper-mountain";
const BUILD = "synthetic";

export type CopperGeoFixture = {
  copper: SyntheticResort;
  manifest: GeoManifest;
  /** File bodies by path relative to the manifest. */
  files: ReadonlyMap<string, unknown>;
};

/**
 * Copper-sized geometry for the plan route without OpenSkiData: the planner's synthetic resort, its first lifts and
 * runs carrying Copper's real OpenStreetMap ids and names from the adapter fixture so the live feed matches them.
 */
export function copperGeoFixture(): CopperGeoFixture {
  const features = readFeatureFixture(SLUG);
  if (!features) throw new Error(`${SLUG} has no openskidata.json fixture`);
  const copper = syntheticCopper({ liftIds: features.lifts, runIds: features.trails });
  const now = new Date().toISOString();
  const path = (file: "area" | "runs" | "lifts" | "summary") => geoPath(BUILD, SLUG, file);
  const manifest: GeoManifest = {
    version: 1,
    build: BUILD,
    generatedAt: now,
    baseUrl: null,
    source: { builtAt: now, osmDataTimestamp: null, downloadedAt: now },
    attribution: features.attribution,
    resorts: {
      [SLUG]: {
        build: BUILD,
        skiAreaIds: ["synthetic-copper"],
        runs: copper.runs.length,
        lifts: copper.lifts.length,
        files: {
          area: path("area"),
          runs: path("runs"),
          lifts: path("lifts"),
          summary: path("summary"),
        },
      },
    },
  };
  return {
    copper,
    manifest,
    files: new Map<string, unknown>([
      [path("runs"), copper.geo.runs],
      [path("lifts"), copper.geo.lifts],
    ]),
  };
}

/** A fetch that serves the fixture's manifest at `manifestUrl` and its files next to it. */
export function fixtureFetch(fixture: CopperGeoFixture, manifestUrl: string): typeof fetch {
  return async (input) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url === manifestUrl) return Response.json(fixture.manifest);
    const path = new URL(url).pathname.replace(/^\//, "");
    const body = fixture.files.get(path);
    return body ? Response.json(body) : new Response("not found", { status: 404 });
  };
}
