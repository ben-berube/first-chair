import { describe, expect, it } from "vitest";

import { runFixture } from "../fixtures.ts";
import { crystalMountain } from "./crystal-mountain.ts";
import { fixtureFor } from "./test-fixtures.ts";

const fixture = fixtureFor("crystal-mountain");

describe("crystal-mountain against its fixture", () => {
  it("lists all 11 lifts by area, before opening day", async () => {
    const { lifts } = await runFixture(crystalMountain, fixture);

    expect(lifts).toHaveLength(11);
    expect(lifts.every((l) => l.status === "closed")).toBe(true);
    expect(lifts.filter((l) => l.zone === "Lower Mountain")).toHaveLength(5);
    expect(lifts.find((l) => l.name === "Mt. Rainier Gondola")).toEqual({
      resortSlug: "crystal-mountain",
      sourceId: "525",
      name: "Mt. Rainier Gondola",
      status: "closed",
      raw: "closed",
      zone: "Frontside",
      observedAt: "2026-12-02T19:44:40.000Z",
    });
  });

  it("reads trails by area", async () => {
    const { trails } = await runFixture(crystalMountain, fixture);

    expect(trails).toHaveLength(86);
    expect(trails.filter((t) => t.zone === "Frontside")).toHaveLength(37);
    expect(trails.filter((t) => t.difficulty === "double-black")).toHaveLength(25);
  });

  it("reads the snow report", async () => {
    const { snow } = await runFixture(crystalMountain, fixture);

    expect(snow).toEqual({
      resortSlug: "crystal-mountain",
      new24h: 15.2,
      new48h: 15.2,
      baseDepth: 58.4,
      seasonTotal: 83.8,
      surface: "Variable Conditions",
      openLifts: 0,
      totalLifts: 11,
      openTrails: 0,
      totalTrails: 86,
      openAcres: 50,
      observedAt: "2026-12-01T22:46:12.000Z",
    });
  });
});
