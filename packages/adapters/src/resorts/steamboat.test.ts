import { describe, expect, it } from "vitest";

import { runFixture } from "../fixtures.ts";
import { steamboat } from "./steamboat.ts";
import { fixtureFor } from "./test-fixtures.ts";

const fixture = fixtureFor("steamboat");

describe("steamboat against its fixture", () => {
  it("reads the lifts, the gondola's two sections separately", async () => {
    const { lifts } = await runFixture(steamboat, fixture);

    expect(lifts).toHaveLength(24);
    expect(lifts.filter((l) => l.status === "scheduled").map((l) => l.name)).toEqual([
      "Wild Blue Gondola Lower",
      "Wild Blue Gondola Upper",
      "South Peak",
      "Sunshine Express",
      "Bonanza",
      "Two Whoops 1",
      "Two Whoops 2",
    ]);
    expect(lifts.find((l) => l.name === "Steamboat Gondola")).toMatchObject({
      status: "closed",
      hours: "8:30 AM - 3:00 PM",
    });
    expect(lifts.find((l) => l.name === "Bar-UE")?.hours).toBeUndefined();
  });

  it("keeps runs and terrain parks, not boundary gates or snowshoe loops", async () => {
    const { trails } = await runFixture(steamboat, fixture);

    expect(trails).toHaveLength(187);
    expect(trails.map((t) => t.name)).not.toContain("Gate 1");
    expect(trails.map((t) => t.name)).not.toContain("Chisholm Trail");
    expect(trails.filter((t) => t.zone === "Terrain Parks").map((t) => t.difficulty)).toEqual([
      "terrain-park",
      "terrain-park",
      "terrain-park",
    ]);
    expect(trails.filter((t) => t.status === "open").map((t) => [t.name, t.raw])).toEqual([
      ["High Noon", "open"],
      ["Right-O-Way", "open"],
      ["Spike", "open"],
      ["Yoo Hoo", "lower_open"],
    ]);
  });

  it("reads the mid-mountain snow stake", async () => {
    const { snow } = await runFixture(steamboat, fixture);

    expect(snow).toEqual({
      resortSlug: "steamboat",
      new24h: 2.5,
      new48h: 2.5,
      new7d: 27.9,
      baseDepth: 22.9,
      seasonTotal: 27.9,
      surface: "Packed Powder / Machine Made",
      openLifts: 0,
      totalLifts: 24,
      openTrails: 4,
      totalTrails: 187,
      openAcres: 50,
      observedAt: "2026-12-01T12:28:10.000Z",
    });
  });
});
