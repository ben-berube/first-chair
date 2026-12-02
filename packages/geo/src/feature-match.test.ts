import { describe, expect, it } from "vitest";

import {
  featureIndex,
  matchCoverage,
  matchFeatures,
  matchStatus,
  nearestNames,
  NameOverridesSchema,
  unclaimedFeatures,
  type MatchFeature,
} from "./feature-match.ts";

const feature = (id: string, name: string | null, status: string | null = "operating") => ({
  id,
  name,
  status,
});

const item = (sourceId: string, name: string) => ({ sourceId, name });

describe("matchFeatures", () => {
  const lifts: MatchFeature[] = [
    feature("way/1", "Super Bee"),
    feature("way/2", "Excelerator"),
    feature("way/3", "Six"),
    feature("way/4", "Rendezvous"),
    feature("way/5", "Rendezvous", "proposed"),
    feature("way/6", "Stinger"),
    feature("way/7", "Slingshot"),
    feature("way/8", null),
  ];

  it("matches exact normalized names", () => {
    const [bee, ex, six] = matchFeatures(
      [item("a", "SuperBee"), item("b", "Excelerator Express"), item("c", "Lift 6")],
      lifts,
    );
    expect(bee).toMatchObject({ method: "exact", featureId: "way/1", featureName: "Super Bee" });
    expect(ex).toMatchObject({ method: "exact", featureId: "way/2" });
    expect(six).toMatchObject({ method: "exact", featureId: "way/3" });
  });

  it("prefers an operating feature over a proposed one of the same name", () => {
    const [m] = matchFeatures([item("a", "Rendezvous")], lifts);
    expect(m!.featureIds).toEqual(["way/4"]);
  });

  it("falls back to token-set similarity above the threshold", () => {
    const [m, miss] = matchFeatures(
      [item("a", "Slingshot/Glide"), item("b", "Tubing Hill")],
      lifts,
    );
    expect(m).toMatchObject({ method: "fuzzy", featureId: "way/7", featureName: "Slingshot" });
    expect(m!.score).toBeCloseTo(0.67, 2);
    expect(miss).toMatchObject({ method: "none", featureId: null, featureIds: [] });
  });

  it("applies overrides first, including a deliberate no-feature", () => {
    const [tubing, bee] = matchFeatures([item("a", "Tubing Hill"), item("b", "Super Bee")], lifts, {
      a: { name: "Tubing Hill", featureIds: ["way/6"] },
      b: { name: "Super Bee", featureIds: [] },
    });
    expect(tubing).toMatchObject({ method: "override", featureId: "way/6" });
    expect(bee).toMatchObject({ method: "override", featureId: null, featureIds: [] });
  });

  it("flags an override whose ids left the build, and matches by name instead", () => {
    const [m] = matchFeatures([item("a", "Super Bee")], lifts, {
      a: { name: "Super Bee", featureIds: ["way/999"] },
    });
    expect(m).toMatchObject({ method: "exact", featureId: "way/1", staleOverride: ["way/999"] });
  });

  it("covers every segment of a trail name", () => {
    const runs = [
      feature("way/10", "Village Way"),
      feature("way/11", "Village Way"),
      feature("way/12", "Andy's Encore"),
    ];
    const [m] = matchFeatures([item("a", "Village Way")], runs);
    expect(m!.featureIds).toEqual(["way/10", "way/11"]);
  });

  it("doesn't let fuzzy matching reuse a name another item matched exactly", () => {
    const runs = [feature("way/1", "Main Vein"), feature("way/2", "Hidden Vein")];
    const [, park] = matchFeatures(
      [item("a", "Main Vein"), item("b", "Superpipe on Main Vein")],
      runs,
    );
    expect(park!.method).toBe("none");
  });

  it("takes tied names only when the feed name is part of each", () => {
    const runs = [
      feature("way/1", "Upper Enchanted Forest"),
      feature("way/2", "Lower Enchanted Forest"),
      feature("way/3", "Upper Jim"),
      feature("way/4", "Upper Fred"),
    ];
    const [forest, upper] = matchFeatures(
      [item("a", "Enchanted Forest"), item("b", "Upper Bob Fred Jim")],
      runs,
    );
    expect(forest).toMatchObject({ method: "fuzzy", featureIds: ["way/1", "way/2"] });
    expect(upper!.method).toBe("none");
  });

  it("gives a feature to the closest feed names when several reach it", () => {
    const runs = [feature("way/1", "Meadow")];
    const [mid, scott] = matchFeatures([item("a", "Mid Meadow"), item("b", "Scott Meadow")], runs);
    expect(mid).toMatchObject({ method: "fuzzy", featureId: "way/1" });
    expect(scott!.method).toBe("none");
  });
});

describe("matchStatus", () => {
  const index = featureIndex({
    lifts: {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [0, 0] },
          properties: {
            id: "hash-a",
            name: "Lift 6",
            sources: [{ type: "openstreetmap", id: "way/9" }],
          },
        },
      ],
    },
    runs: {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [0, 0] },
          properties: {
            id: "hash-b",
            name: "Six",
            sources: [{ type: "openstreetmap", id: "way/20" }],
          },
        },
      ],
    },
  });

  it("keys features by OSM id and keeps lifts and runs apart", () => {
    const matches = matchStatus(
      { lifts: [item("l", "Six")], trails: [item("t", "Lift 6")] },
      index,
      NameOverridesSchema.parse({}),
    );
    expect(matches.lifts[0]!.featureId).toBe("way/9");
    expect(matches.trails[0]!.featureId).toBe("way/20");
  });
});

describe("report helpers", () => {
  const runs = [
    feature("way/1", "Main Vein"),
    feature("way/2", "Hidden Vein"),
    feature("way/3", "Loverly Lane"),
    feature("way/4", "Old Road", "abandoned"),
  ];
  const matches = matchFeatures([item("a", "Main Vein"), item("b", "Kid's Arena")], runs);

  it("counts coverage by method", () => {
    expect(matchCoverage(matches)).toEqual({
      total: 2,
      matched: 1,
      ratio: 0.5,
      byMethod: { override: 0, exact: 1, fuzzy: 0, none: 1 },
    });
    expect(matchCoverage([]).ratio).toBe(1);
  });

  it("ranks the nearest names for a miss", () => {
    expect(nearestNames("Superpipe on Main Vein", runs, 2).map((c) => c.name)).toEqual([
      "Main Vein",
      "Hidden Vein",
    ]);
  });

  it("lists operating features nothing matched", () => {
    expect(unclaimedFeatures(runs, matches).map((f) => f.id)).toEqual(["way/2", "way/3"]);
  });
});
