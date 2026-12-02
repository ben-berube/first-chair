import { describe, expect, it } from "vitest";

import { assignFeatureIds, stableFeatureId } from "./feature-id.ts";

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

describe("assignFeatureIds", () => {
  it("falls back to every source id, then a suffix, when two features share an id", () => {
    const shared = { type: "openstreetmap", id: "way/1" };
    expect(
      assignFeatureIds([
        { id: "a", sources: [{ type: "openstreetmap", id: "way/5" }] },
        { id: "b", sources: [shared, { type: "openstreetmap", id: "way/8" }] },
        { id: "c", sources: [shared, { type: "skimap.org", id: 3 }] },
        { id: "d", sources: [shared] },
        { id: "e", sources: [shared] },
      ]),
    ).toEqual(["way/5", "way/1+way/8", "skimap.org/3+way/1", "way/1", "way/1~2"]);
  });
});
