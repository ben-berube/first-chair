import { describe, expect, it } from "vitest";

import { runFixture } from "../fixtures.ts";
import { deerValley } from "./deer-valley.ts";
import { fixtureFor } from "./test-fixtures.ts";

const fixture = fixtureFor("deer-valley");

describe("deer-valley against its fixture", () => {
  it("lists the 32 lifts the feed counts, leaving out the gondola's mid station", async () => {
    const { lifts } = await runFixture(deerValley, fixture);

    expect(lifts).toHaveLength(32);
    expect(lifts.map((l) => l.name)).not.toContain("East Village Gondola Mid Station");
    expect(lifts.map((l) => l.name)).toContain("East Village Gondola");
    expect(lifts.filter((l) => l.status === "open").map((l) => l.name)).toEqual([
      "Wasatch Express",
      "Carpenter Express",
      "Homestake Express",
    ]);
    expect(lifts.find((l) => l.name === "Carpenter Express")).toEqual({
      resortSlug: "deer-valley",
      sourceId: "132",
      name: "Carpenter Express",
      status: "open",
      raw: "open",
      zone: "Bald Eagle Mountain",
      hours: "11:00 AM - 4:15 PM",
      observedAt: "2026-12-02T19:44:40.000Z",
    });
  });

  it("reads trails by peak, Expanded Excellence included", async () => {
    const { trails } = await runFixture(deerValley, fixture);

    expect(trails).toHaveLength(234);
    expect(trails.filter((t) => t.status === "open")).toHaveLength(4);
    expect(trails.filter((t) => t.zone === "Big Dutch Peak")).toHaveLength(20);
    expect(trails.find((t) => t.name === "Birdseye")).toMatchObject({
      status: "open",
      difficulty: "blue",
      zone: "Bald Mountain",
    });
  });

  it("reads the snow report", async () => {
    const { snow } = await runFixture(deerValley, fixture);

    expect(snow).toEqual({
      resortSlug: "deer-valley",
      new24h: 0,
      new48h: 2.5,
      new7d: 0,
      baseDepth: 45.7,
      seasonTotal: 76.2,
      openLifts: 3,
      totalLifts: 32,
      openTrails: 4,
      totalTrails: 234,
      observedAt: "2026-12-02T12:57:43.000Z",
    });
  });
});
