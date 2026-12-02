import { describe, expect, it } from "vitest";

import { runFixture } from "../fixtures.ts";
import { copperMountain } from "./copper-mountain.ts";
import { fixtureFor } from "./test-fixtures.ts";

const fixture = fixtureFor("copper-mountain");
const fetchedAt = "2026-12-02T12:00:00.000Z";

describe("copper-mountain against its fixture", () => {
  it("reads every winter lift with its sector, hours, and the feed's status word", async () => {
    const { lifts } = await runFixture(copperMountain, fixture);

    expect(lifts).toHaveLength(23);
    expect(lifts.find((l) => l.name === "American Eagle")).toEqual({
      resortSlug: "copper-mountain",
      sourceId: "d23898e4-47bf-4458-bc68-cbdc0d7b6434",
      name: "American Eagle",
      status: "open",
      raw: "open",
      zone: "Center",
      hours: "9A-4P",
      observedAt: fetchedAt,
    });
    expect(lifts.filter((l) => l.status === "open").map((l) => l.name)).toEqual([
      "Pitchfork",
      "Easy Rider",
      "American Eagle",
      "Excelerator",
      "American Flyer",
    ]);
    expect(lifts.find((l) => l.name === "Super Bee")).toMatchObject({
      status: "closed",
      zone: "East",
    });
  });

  it("keeps the alpine trails and terrain parks the resort's page lists, not bike, hiking, uphill, or Nordic", async () => {
    const { trails } = await runFixture(copperMountain, fixture);

    expect(trails).toHaveLength(166);
    expect(trails.filter((t) => t.difficulty !== "terrain-park")).toHaveLength(157);
    expect(trails.map((t) => t.name)).not.toContain("Rocky Mountain Coaster");
    expect(trails.filter((t) => t.difficulty === "terrain-park")).toHaveLength(9);
    expect(trails.find((t) => t.name === "Ptarmigan")).toEqual({
      resortSlug: "copper-mountain",
      sourceId: expect.any(String),
      name: "Ptarmigan",
      status: "open",
      raw: "open",
      zone: "Center",
      difficulty: "blue",
      groomed: true,
      observedAt: fetchedAt,
    });
    expect(new Set(trails.map((t) => t.difficulty))).toEqual(
      new Set(["green", "blue", "black", "double-black", "terrain-park"]),
    );
  });

  it("reads the 5 a.m. snow report and sums open acres the way the resort's page does", async () => {
    const { snow } = await runFixture(copperMountain, fixture);

    expect(snow).toEqual({
      resortSlug: "copper-mountain",
      new24h: 0,
      new48h: 0,
      new7d: 22.9,
      baseDepth: 45.7,
      seasonTotal: 58.4,
      openLifts: 5,
      totalLifts: 23,
      openTrails: 8,
      totalTrails: 166,
      openAcres: 129.3,
      observedAt: "2026-12-01T12:00:00.000Z",
    });
  });
});
