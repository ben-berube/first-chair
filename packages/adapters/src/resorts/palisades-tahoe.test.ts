import { describe, expect, it } from "vitest";

import { runFixture } from "../fixtures.ts";
import { palisadesTahoe } from "./palisades-tahoe.ts";
import { fixtureFor } from "./test-fixtures.ts";

const fixture = fixtureFor("palisades-tahoe");
const feedTime = "2026-12-02T19:44:40.000Z";

describe("palisades-tahoe against its fixture", () => {
  it("lists all 39 lifts, each tagged Palisades or Alpine", async () => {
    const { lifts } = await runFixture(palisadesTahoe, fixture);

    expect(lifts).toHaveLength(39);
    expect(lifts.filter((l) => l.zone === "Palisades")).toHaveLength(26);
    expect(lifts.filter((l) => l.zone === "Alpine").map((l) => l.name)).toEqual([
      "Alpine Bowl Chair",
      "Base to Base Gondola to Palisades",
      "Big Carpet",
      "Kangaroo",
      "Roundhouse",
      "Summit Express",
      "Yellow",
      "Lakeview",
      "Meadow",
      "Scott",
      "Subway",
      "Treeline Cirque",
      "Sherwood Express",
    ]);
    expect(lifts.find((l) => l.name === "KT-22 Express")).toEqual({
      resortSlug: "palisades-tahoe",
      sourceId: "589",
      name: "KT-22 Express",
      status: "closed",
      raw: "closed",
      zone: "Palisades",
      waitMinutes: 0,
      hours: "9:00 AM - 4:00 PM",
      observedAt: feedTime,
    });
  });

  it("keeps a mechanical hold as a hold, which the resort's own total counts as open", async () => {
    const { lifts } = await runFixture(palisadesTahoe, fixture);

    expect(lifts.filter((l) => l.status === "open")).toHaveLength(14);
    expect(lifts.find((l) => l.name === "Treeline Cirque")).toMatchObject({
      status: "hold",
      raw: "mechanical_hold",
      zone: "Alpine",
    });
  });

  it("reads trails on both sides", async () => {
    const { trails } = await runFixture(palisadesTahoe, fixture);

    expect(trails).toHaveLength(301);
    expect(trails.filter((t) => t.zone === "Alpine")).toHaveLength(109);
    expect(trails.filter((t) => t.status === "open")).toHaveLength(92);
    expect(trails.filter((t) => t.difficulty === "terrain-park")).toHaveLength(5);
  });

  it("reads the snow report", async () => {
    const { snow } = await runFixture(palisadesTahoe, fixture);

    expect(snow).toEqual({
      resortSlug: "palisades-tahoe",
      new24h: 0,
      new7d: 7.6,
      baseDepth: 68.6,
      seasonTotal: 188,
      surface: "Machine Groomed Variable Conditions",
      openLifts: 14,
      totalLifts: 39,
      openTrails: 92,
      totalTrails: 301,
      openAcres: 2630,
      observedAt: "2026-12-02T19:07:13.000Z",
    });
  });
});
