import { describe, expect, it } from "vitest";

import { runFixture } from "../fixtures.ts";
import { arapahoeBasin } from "./arapahoe-basin.ts";
import { fixtureFor } from "./test-fixtures.ts";

const fixture = fixtureFor("arapahoe-basin");

describe("arapahoe-basin against its fixture", () => {
  it("reads all nine lifts by area", async () => {
    const { lifts } = await runFixture(arapahoeBasin, fixture);

    expect(lifts.map((l) => [l.name, l.status, l.zone])).toEqual([
      ["Black Mountain Express Lift", "scheduled", "Front Side Terrain"],
      ["Lenawee Express Lift", "scheduled", "Front Side Terrain"],
      ["Pallavicini Lift", "closed", "Pallavicini"],
      ["Molly Hogan Lift", "scheduled", "Molly Hogan"],
      ["Molly's Magic Carpet", "closed", "Molly Hogan"],
      ["Pika Place Carpet", "scheduled", "Molly Hogan"],
      ["Beavers", "closed", "The Beavers"],
      ["Zuma Lift", "closed", "Montezuma Bowl"],
      ["Lazy J Tow", "closed", "Montezuma Bowl"],
    ]);
  });

  it("reads the early-season partial opening: four groomed runs off the front side", async () => {
    const { trails } = await runFixture(arapahoeBasin, fixture);

    expect(trails).toHaveLength(155);
    expect(
      trails.filter((t) => t.status === "open").map((t) => [t.name, t.difficulty, t.zone]),
    ).toEqual([
      ["High Noon", "blue", "Front Side Terrain"],
      ["Lenawee Face", "blue", "Front Side Terrain"],
      ["Molly Hogan", "green", "Molly Hogan"],
      ["Pika Place", "green", "Molly Hogan"],
    ]);
  });

  it("reads the snow report from the only stake A-Basin publishes, mid-mountain", async () => {
    const { snow } = await runFixture(arapahoeBasin, fixture);

    expect(snow).toEqual({
      resortSlug: "arapahoe-basin",
      new24h: 0,
      new48h: 0,
      new7d: 43.2,
      baseDepth: 45.7,
      seasonTotal: 68.6,
      surface: "Machine Groomed",
      openLifts: 0,
      totalLifts: 9,
      openTrails: 4,
      totalTrails: 155,
      openAcres: 0,
      observedAt: "2026-12-01T12:34:19.000Z",
    });
  });
});
