import { describe, expect, it } from "vitest";
import { createRouter, keepRun, slimLift, slimRun, slimSkiArea } from "./filter.ts";
import type { ResortMatch } from "./match.ts";
import { COPPER_CENTER, lift, offset, run, skiArea, square } from "./test-fixtures.ts";

const copper = skiArea("copper", "Copper Mountain", square(COPPER_CENTER, 2));
const breck = skiArea("breck", "Breckenridge", square(offset(COPPER_CENTER, 10, 0), 2));
const pointArea = skiArea("point", "Point Only", {
  type: "Point",
  coordinates: offset(COPPER_CENTER, 0, 20),
});
const skiAreas = new Map([copper, breck, pointArea].map((a) => [a.properties.id, a]));

const match = (slug: string, ...ids: string[]): ResortMatch => ({
  slug,
  method: "name",
  areas: ids.map((id) => ({ id, name: null, osmIds: [], distanceKm: 0, reason: "name" })),
  nearest: [],
});

describe("createRouter", () => {
  const route = createRouter(
    [match("copper-mountain", "copper"), match("point-resort", "point")],
    skiAreas,
  );

  it("routes features by their OpenSkiData ski area link", () => {
    expect(route(run("a", [COPPER_CENTER], [copper]))).toEqual(["copper-mountain"]);
    expect(route(run("b", [COPPER_CENTER], [breck]))).toEqual([]);
    expect(route(lift("c", [COPPER_CENTER], [copper, breck]))).toEqual(["copper-mountain"]);
  });

  it("routes unlinked features that touch a matched polygon or its buffer", () => {
    const inside = run(
      "inside",
      [offset(COPPER_CENTER, 0.5, 0.5), offset(COPPER_CENTER, 0.6, 0.6)],
      [],
    );
    const justOutside = run(
      "edge",
      [offset(COPPER_CENTER, 2.1, 0), offset(COPPER_CENTER, 3, 0)],
      [],
    );
    const farOutside = run("far", [offset(COPPER_CENTER, 3, 0), offset(COPPER_CENTER, 4, 0)], []);
    expect(route(inside)).toEqual(["copper-mountain"]);
    expect(route(justOutside)).toEqual(["copper-mountain"]);
    expect(route(farOutside)).toEqual([]);
  });

  it("does not use a point-only ski area for the polygon fallback", () => {
    expect(route(run("near-point", [offset(COPPER_CENTER, 0, 20)], []))).toEqual([]);
  });

  it("routes to every resort that claims a shared ski area", () => {
    const shared = createRouter(
      [match("zermatt", "copper"), match("cervinia", "copper")],
      skiAreas,
    );
    expect(shared(run("x", [COPPER_CENTER], [copper])).sort()).toEqual(["cervinia", "zermatt"]);
  });
});

describe("keepRun", () => {
  it("keeps downhill, terrain parks, and connectors by default", () => {
    expect(keepRun({ uses: ["downhill"] })).toBe(true);
    expect(keepRun({ uses: ["snow_park"] })).toBe(true);
    expect(keepRun({ uses: ["connection"] })).toBe(true);
    expect(keepRun({ uses: ["nordic"] })).toBe(false);
    expect(keepRun({ uses: ["skitour", "downhill"] })).toBe(true);
  });

  it("keeps other uses behind the filter", () => {
    expect(keepRun({ uses: ["nordic"] }, ["nordic"])).toBe(true);
    expect(keepRun({ uses: ["sled"] }, "all")).toBe(true);
  });
});

describe("slimming", () => {
  it("replaces embedded ski areas with ids and drops places and viewport hints", () => {
    const slim = slimRun(run("a", [COPPER_CENTER], [copper], { grooming: "classic" })).properties;
    expect(slim.skiAreaIds).toEqual(["copper"]);
    expect(slim.grooming).toBe("classic");
    expect(slim).not.toHaveProperty("skiAreas");
    expect(slim).not.toHaveProperty("places");
    expect(slim).not.toHaveProperty("viewportHint");
    expect(slimLift(lift("l", [COPPER_CENTER], [copper])).properties).toMatchObject({
      skiAreaIds: ["copper"],
      liftType: "chair_lift",
    });
    expect(slimSkiArea(copper).properties).not.toHaveProperty("places");
  });
});
