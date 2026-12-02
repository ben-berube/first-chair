import { describe, expect, it } from "vitest";

import { weatherPointsFor } from "./points.ts";

describe("weatherPointsFor", () => {
  it("derives a mid point halfway between base and summit when the registry has none", () => {
    const points = weatherPointsFor({
      weatherPoints: { base: [-106.146, 39.49878, 2960], summit: [-106.15693, 39.47177, 3753] },
    });
    expect(points).toEqual([
      { point: "base", lng: -106.146, lat: 39.49878, elevationM: 2960, derived: false },
      { point: "mid", lng: -106.15146, lat: 39.48528, elevationM: 3357, derived: true },
      { point: "summit", lng: -106.15693, lat: 39.47177, elevationM: 3753, derived: false },
    ]);
  });

  it("uses the registry's mid point when there is one", () => {
    const [, mid] = weatherPointsFor({
      weatherPoints: { base: [0, 0, 1000], mid: [1, 1, 1600], summit: [2, 2, 2000] },
    });
    expect(mid).toEqual({ point: "mid", lng: 1, lat: 1, elevationM: 1600, derived: false });
  });
});
