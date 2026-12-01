import { getResort, RESORTS } from "@firstchair/resorts";
import { describe, expect, it } from "vitest";

import { HEADLINE_SLUG, MARKER_RADIUS, resortPoints } from "./globe-points";

describe("resortPoints", () => {
  const { features } = resortPoints(RESORTS);

  it("has one point per registry resort, keyed by slug", () => {
    expect(features).toHaveLength(RESORTS.length);
    expect(new Set(features.map((f) => f.id)).size).toBe(RESORTS.length);
    const copper = features.find((f) => f.id === "copper-mountain")!;
    expect(copper.geometry.coordinates).toEqual([...getResort("copper-mountain")!.center]);
  });

  it("sizes points by tier and draws the biggest last", () => {
    expect(MARKER_RADIUS.unlimited).toBeGreaterThan(MARKER_RADIUS["seven-day"]);
    expect(MARKER_RADIUS["seven-day"]).toBeGreaterThan(MARKER_RADIUS.bonus);
    const radii = features.map((f) => f.properties.radius);
    expect(radii).toEqual([...radii].sort((a, b) => a - b));
    for (const f of features) expect(f.properties.radius).toBe(MARKER_RADIUS[f.properties.tier]);
  });

  it("headlines a resort that exists", () => {
    expect(getResort(HEADLINE_SLUG)?.tier).toBe("unlimited");
  });
});
