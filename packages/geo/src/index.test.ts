import { describe, expect, it } from "vitest";
import {
  GEO_MANIFEST_PATH,
  GeoManifestSchema,
  OPENSKIDATA_ATTRIBUTION,
  PACKAGE_NAME,
  geoPath,
  resortGeoUrl,
  type GeoManifest,
} from "./index.ts";
import { buildIdOf } from "./openskidata/source.ts";

describe("@firstchair/geo", () => {
  it("exports its package name", () => {
    expect(PACKAGE_NAME).toBe("@firstchair/geo");
  });

  it("credits OpenStreetMap contributors (ODbL) and OpenSkiMap", () => {
    expect(OPENSKIDATA_ATTRIBUTION.text).toMatch(/OpenStreetMap contributors/);
    expect(OPENSKIDATA_ATTRIBUTION.text).toMatch(/ODbL/);
    expect(OPENSKIDATA_ATTRIBUTION.text).toMatch(/OpenSkiMap/);
    expect(OPENSKIDATA_ATTRIBUTION.html).toMatch(/openstreetmap\.org\/copyright/);
  });
});

describe("manifest", () => {
  const manifest: GeoManifest = {
    version: 1,
    build: "20261201T005514Z",
    generatedAt: "2026-12-01T16:00:00.000Z",
    baseUrl: "https://store.public.blob.vercel-storage.com/",
    source: {
      builtAt: "2026-12-01T00:55:14.225Z",
      osmDataTimestamp: null,
      downloadedAt: "2026-12-01T15:44:19.000Z",
    },
    attribution: OPENSKIDATA_ATTRIBUTION.text,
    resorts: {
      "copper-mountain": {
        build: "20261201T005514Z",
        skiAreaIds: ["abc"],
        runs: 157,
        lifts: 28,
        files: {
          area: geoPath("20261201T005514Z", "copper-mountain", "area"),
          runs: geoPath("20261201T005514Z", "copper-mountain", "runs"),
          lifts: geoPath("20261201T005514Z", "copper-mountain", "lifts"),
          summary: geoPath("20261201T005514Z", "copper-mountain", "summary"),
        },
      },
    },
  };

  it("lays out Blob paths per build and resort", () => {
    expect(GEO_MANIFEST_PATH).toBe("geo/manifest.json");
    expect(geoPath("20261201T005514Z", "copper-mountain", "runs")).toBe(
      "geo/20261201T005514Z/copper-mountain/runs.geojson",
    );
  });

  it("resolves resort file URLs against the Blob origin", () => {
    expect(GeoManifestSchema.parse(manifest)).toEqual(manifest);
    expect(resortGeoUrl(manifest, "copper-mountain", "lifts")).toBe(
      "https://store.public.blob.vercel-storage.com/geo/20261201T005514Z/copper-mountain/lifts.geojson",
    );
    expect(resortGeoUrl(manifest, "winter-park", "runs")).toBeUndefined();
  });
});

describe("buildIdOf", () => {
  it("turns the build finish time into a compact id", () => {
    expect(
      buildIdOf({ formatVersion: "16.0.0", run: { finishedAt: "2026-12-01T00:55:14.225Z" } }),
    ).toBe("20261201T005514Z");
    expect(() => buildIdOf({ formatVersion: "16.0.0", run: { finishedAt: "soon" } })).toThrow(
      /invalid/,
    );
  });
});
