import { describe, expect, it } from "vitest";

import { runFixture } from "../fixtures.ts";
import { solitude } from "./solitude.ts";
import { fixtureFor } from "./test-fixtures.ts";

const fixture = fixtureFor("solitude");

describe("solitude against its fixture", () => {
  it("lists the 9 lifts the feed counts, leaving out the beginner carpet", async () => {
    const { lifts } = await runFixture(solitude, fixture);

    expect(lifts.map((l) => [l.name, l.status])).toEqual([
      ["Link", "open"],
      ["Moonbeam Express", "open"],
      ["Soli Parks Tow", "closed"],
      ["Eagle Express", "open"],
      ["Powderhorn II", "closed"],
      ["Apex Express", "open"],
      ["Sunrise", "closed"],
      ["Summit Express", "closed"],
      ["Honeycomb Return", "closed"],
    ]);
    expect(lifts.find((l) => l.name === "Apex Express")).toEqual({
      resortSlug: "solitude",
      sourceId: "537",
      name: "Apex Express",
      status: "open",
      raw: "open",
      zone: "Solitude Canyon",
      hours: "9:00 AM - 4:00 PM",
      observedAt: "2026-12-02T19:44:40.000Z",
    });
  });

  it("reads alpine trails and leaves out the Nordic Center's tracks", async () => {
    const { trails } = await runFixture(solitude, fixture);

    expect(trails).toHaveLength(90);
    expect(trails.map((t) => t.zone)).not.toContain("Nordic");
    expect(trails.filter((t) => t.zone === "Honeycomb Canyon")).toHaveLength(14);
    expect(trails.find((t) => t.name === "Dean's Dash")).toMatchObject({
      status: "open",
      difficulty: "green",
      groomed: true,
    });
  });

  it("reads the snow report", async () => {
    const { snow } = await runFixture(solitude, fixture);

    expect(snow).toEqual({
      resortSlug: "solitude",
      new24h: 2.5,
      new48h: 7.6,
      new7d: 15.2,
      baseDepth: 71.1,
      seasonTotal: 167.6,
      surface: "Variable Conditions",
      openLifts: 4,
      totalLifts: 9,
      openTrails: 12,
      totalTrails: 90,
      openAcres: 0,
      observedAt: "2026-12-02T12:06:43.000Z",
    });
  });
});
