import type { Feature, SlimLiftProperties, SlimRunProperties } from "@firstchair/geo";
import { describe, expect, it } from "vitest";

import {
  buildResortFeatures,
  distanceM,
  featureLabel,
  geometryLines,
  liftKind,
  runDifficulty,
  stableFeatureId,
} from "./resort-features";

type Source = { type: string; id: string | number };

function run(
  props: Partial<SlimRunProperties> & { sources?: Source[] },
  coordinates: number[][] = [
    [-106.15, 39.48, 3400],
    [-106.15, 39.479, 3350],
  ],
): Feature<SlimRunProperties> {
  return {
    type: "Feature",
    geometry: { type: "LineString", coordinates },
    properties: {
      type: "run",
      id: "hash-run",
      name: "Andy's Encore",
      ref: null,
      uses: ["downhill"],
      difficulty: "intermediate",
      sources: [{ type: "openstreetmap", id: "way/1" }],
      skiAreaIds: ["a"],
      ...props,
    } as SlimRunProperties,
  };
}

function lift(
  props: Partial<SlimLiftProperties> & { sources?: Source[] },
  coordinates: number[][] = [
    [-106.1558, 39.4996, 2973],
    [-106.1564, 39.4836, 3418],
  ],
): Feature<SlimLiftProperties> {
  return {
    type: "Feature",
    geometry: { type: "LineString", coordinates },
    properties: {
      type: "lift",
      id: "hash-lift",
      name: "American Eagle",
      ref: null,
      liftType: "mixed_lift",
      capacity: 3400,
      duration: 372,
      occupancy: 8,
      sources: [{ type: "openstreetmap", id: "way/48031627" }],
      skiAreaIds: ["a"],
      ...props,
    } as SlimLiftProperties,
  };
}

const collection = <P>(features: Feature<P>[]) => ({
  type: "FeatureCollection" as const,
  features,
});

describe("distanceM", () => {
  it("measures a thousandth of a degree of latitude as about 111 m", () => {
    expect(distanceM([-106, 39.48], [-106, 39.481])).toBeCloseTo(111.2, 0);
  });
});

describe("geometryLines", () => {
  it("draws lines as-is, polygons by their outer ring, and points not at all", () => {
    const a = [
      [0, 0],
      [1, 1],
    ];
    const ring = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ];
    const hole = [
      [0.2, 0.2],
      [0.3, 0.2],
      [0.2, 0.2],
    ];
    expect(geometryLines({ type: "LineString", coordinates: a })).toEqual([a]);
    expect(geometryLines({ type: "LineString", coordinates: [[0, 0]] })).toEqual([]);
    expect(geometryLines({ type: "MultiLineString", coordinates: [a, [[2, 2]]] })).toEqual([a]);
    expect(geometryLines({ type: "Polygon", coordinates: [ring, hole] })).toEqual([ring]);
    expect(geometryLines({ type: "MultiPolygon", coordinates: [[ring, hole], [ring]] })).toEqual([
      ring,
      ring,
    ]);
    expect(geometryLines({ type: "Point", coordinates: [0, 0] })).toEqual([]);
  });
});

describe("stableFeatureId", () => {
  it("prefers the lowest OSM id, then Skimap.org, then the content hash", () => {
    expect(
      stableFeatureId({
        id: "hash",
        sources: [
          { type: "openstreetmap", id: "way/9" },
          { type: "skimap.org", id: 12 },
          { type: "openstreetmap", id: "way/10" },
        ],
      }),
    ).toBe("way/10");
    expect(stableFeatureId({ id: "hash", sources: [{ type: "skimap.org", id: 12 }] })).toBe(
      "skimap.org/12",
    );
    expect(stableFeatureId({ id: "hash", sources: [] })).toBe("hash");
  });
});

describe("runDifficulty", () => {
  const rate = (difficulty: SlimRunProperties["difficulty"], difficultyConvention?: string) =>
    runDifficulty({ uses: ["downhill"], difficulty, difficultyConvention });

  it("maps North American ratings to trail-sign classes", () => {
    expect(rate("novice")).toBe("green");
    expect(rate("easy")).toBe("green");
    expect(rate("intermediate")).toBe("blue");
    expect(rate("advanced")).toBe("black");
    expect(rate("expert")).toBe("double-black");
    expect(rate("extreme")).toBe("double-black");
    expect(rate(null)).toBe("unknown");
  });

  it("uses red pistes only under the European and Japanese conventions", () => {
    expect(rate("easy", "europe")).toBe("blue");
    expect(rate("intermediate", "europe")).toBe("red");
    expect(rate("expert", "europe")).toBe("black");
    expect(rate("intermediate", "japan")).toBe("red");
    expect(rate("easy", "japan")).toBe("green");
  });

  it("colors terrain parks as parks whatever their rating", () => {
    expect(runDifficulty({ uses: ["downhill", "snow_park"], difficulty: "advanced" })).toBe("park");
  });
});

describe("liftKind", () => {
  it("groups OSM aerialway types by how they draw", () => {
    expect(liftKind("cable_car")).toBe("tram");
    expect(liftKind("gondola")).toBe("gondola");
    expect(liftKind("mixed_lift")).toBe("gondola");
    expect(liftKind("chair_lift")).toBe("chair");
    expect(liftKind("t-bar")).toBe("surface");
    expect(liftKind("magic_carpet")).toBe("surface");
    expect(liftKind("zip_line")).toBe("other");
    expect(liftKind(null)).toBe("other");
  });
});

describe("buildResortFeatures", () => {
  it("normalizes runs with length, vertical, and pitch", () => {
    const { runs } = buildResortFeatures("copper-mountain", {
      runs: collection([
        run({
          elevationProfile: { heights: [3400, 3390, 3370, 3350], resolution: 25 },
          grooming: "classic",
        }),
      ]),
      lifts: null,
      area: null,
    });
    const r = runs[0]!;
    expect(r).toMatchObject({
      id: "way/1",
      difficulty: "blue",
      rating: "intermediate",
      grooming: "classic",
    });
    expect(r.lengthM).toBeCloseTo(111.2, 0);
    expect(r.verticalM).toBe(50);
    expect(r.avgPitchDeg).toBeCloseTo(24.2, 0);
    expect(r.maxPitchDeg).toBeCloseTo(38.7, 0);
  });

  it("falls back to coordinate heights for vertical and gives area runs no length", () => {
    const { runs } = buildResortFeatures("x", {
      runs: collection([
        run({}),
        {
          ...run({ sources: [{ type: "openstreetmap", id: "way/2" }] }),
          geometry: {
            type: "Polygon",
            coordinates: [
              [
                [0, 0, 10],
                [0.001, 0, 30],
                [0.001, 0.001, 20],
                [0, 0, 10],
              ],
            ],
          },
        },
      ]),
      lifts: null,
      area: null,
    });
    expect(runs[0]!.verticalM).toBe(50);
    expect(runs[0]!.maxPitchDeg).toBeNull();
    expect(runs[1]).toMatchObject({ lengthM: null, verticalM: 20, avgPitchDeg: null });
  });

  it("normalizes lifts, using stations when present and line ends otherwise", () => {
    const { lifts, byId } = buildResortFeatures("copper-mountain", {
      runs: null,
      lifts: collection([
        lift({
          stations: [
            { geometry: { type: "Point", coordinates: [-106.1558, 39.4996, 2970] } },
            { geometry: { type: "Point", coordinates: [-106.1564, 39.4836, 3420] } },
          ],
        }),
        lift({ name: " ", liftType: "t-bar", sources: [{ type: "openstreetmap", id: "way/7" }] }),
      ]),
      area: null,
    });
    const eagle = lifts[0]!;
    expect(eagle).toMatchObject({
      id: "way/48031627",
      liftKind: "gondola",
      capacity: 3400,
      durationS: 372,
      verticalM: 450,
    });
    expect(eagle.lengthM).toBeGreaterThan(1770);
    expect(eagle.lengthM).toBeLessThan(1790);
    expect(eagle.stations).toHaveLength(2);
    expect(byId.get("way/48031627")).toBe(eagle);

    const tbar = lifts[1]!;
    expect(tbar.name).toBeNull();
    expect(tbar.verticalM).toBe(445);
    expect(tbar.stations).toEqual([
      [-106.1558, 39.4996, 2973],
      [-106.1564, 39.4836, 3418],
    ]);
    expect(featureLabel(tbar)).toBe("Unnamed surface lift");
  });

  it("keeps ids unique when features share a lowest source id", () => {
    const shared = { type: "openstreetmap", id: "way/5" } as const;
    const { runs } = buildResortFeatures("x", {
      runs: collection([
        run({ sources: [shared, { type: "openstreetmap", id: "way/8" }] }),
        run({ sources: [shared, { type: "skimap.org", id: 3 }] }),
        run({ sources: [shared] }),
        run({ sources: [shared] }),
      ]),
      lifts: null,
      area: null,
    });
    const ids = runs.map((r) => r.id);
    expect(ids).toEqual(["way/5+way/8", "skimap.org/3+way/5", "way/5", "way/5~2"]);
  });

  it("drops features with nothing to draw", () => {
    const { runs } = buildResortFeatures("x", {
      runs: collection([{ ...run({}), geometry: { type: "Point", coordinates: [0, 0] } }]),
      lifts: null,
      area: null,
    });
    expect(runs).toEqual([]);
  });
});
