import { getAdapter } from "@firstchair/adapters";
import { latestFixture, readFeatureFixture, runFixture } from "@firstchair/adapters/fixtures";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { GeoLoader } from "@/lib/map/resort-geo";

import { featureIndexSource, matchResult } from "./features";
import { toSnapshotRows } from "./snapshots";

const fetchedAt = new Date("2026-12-02T17:00:00.000Z");
const timezone = "America/Denver";

async function copper() {
  const result = await runFixture(
    getAdapter("copper-mountain")!,
    latestFixture("copper-mountain")!,
  );
  const snapshot = readFeatureFixture("copper-mountain")!;
  return { result, source: async () => snapshot };
}

describe("feature matching on snapshot rows", () => {
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("gives every Copper lift row a featureId", async () => {
    const { result, source } = await copper();
    const matches = await matchResult("copper-mountain", result, source);
    const rows = toSnapshotRows(result, { fetchedAt, timezone, matches });

    expect(rows.lifts).toHaveLength(23);
    expect(rows.lifts.every((row) => typeof row.featureId === "string")).toBe(true);
    expect(rows.lifts.find((row) => row.name === "Tubing Hill")?.featureId).toBe("way/258694153");
    expect(rows.lifts.find((row) => row.name === "Excelerator")).toMatchObject({
      featureId: "way/48031625",
      featureIds: ["way/48031625"],
    });
    const matchedTrails = rows.trails.filter((row) => row.featureId !== null);
    expect(matchedTrails.length / rows.trails.length).toBeGreaterThanOrEqual(0.85);
    expect(rows.trails.every((row) => Array.isArray(row.featureIds))).toBe(true);
  });

  it("logs coverage for the fetch", async () => {
    const { result, source } = await copper();
    await matchResult("copper-mountain", result, source);
    const line = JSON.parse(String(vi.mocked(console.log).mock.calls.at(-1)?.[0]));
    expect(line).toMatchObject({
      event: "feature_match",
      adapter: "copper-mountain",
      lifts: { matched: 23, total: 23 },
    });
  });

  it("leaves the feature columns null when no geo build is loaded", async () => {
    const { result } = await copper();
    expect(await matchResult("copper-mountain", result, async () => null)).toBeNull();
    const rows = toSnapshotRows(result, { fetchedAt, timezone, matches: null });
    expect(rows.lifts[0]).toMatchObject({ featureId: null, featureIds: null });
    expect(rows.trails[0]).toMatchObject({ featureId: null, featureIds: null });
  });
});

describe("featureIndexSource", () => {
  const loader = (files: Partial<Record<"lifts" | "runs", unknown>>): GeoLoader => ({
    manifest: async () => null,
    file: (async (_slug: string, layer: "lifts" | "runs") =>
      files[layer] ?? null) as GeoLoader["file"],
  });

  it("is null for a resort with no published lifts or runs", async () => {
    expect(await featureIndexSource(loader({}))("copper-mountain")).toBeNull();
  });

  it("indexes lifts and runs by OSM id", async () => {
    const collection = (id: string, name: string) => ({
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [0, 0] },
          properties: { id: "hash", name, sources: [{ type: "openstreetmap", id }] },
        },
      ],
    });
    const index = await featureIndexSource(
      loader({ lifts: collection("way/1", "Super Bee"), runs: collection("way/2", "Main Vein") }),
    )("copper-mountain");
    expect(index).toEqual({
      lifts: [{ id: "way/1", name: "Super Bee", status: null }],
      trails: [{ id: "way/2", name: "Main Vein", status: null }],
    });
  });
});
