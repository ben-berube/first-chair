import { describe, expect, it } from "vitest";

import { runFixture } from "../fixtures.ts";
import { fixtureFor } from "./test-fixtures.ts";
import { winterPark } from "./winter-park.ts";

const fixture = fixtureFor("winter-park");
const feedTime = "2026-12-02T01:22:40.000Z";

describe("winter-park against its fixture", () => {
  it("lists the 24 lifts the feed counts, each tagged with its territory", async () => {
    const { lifts } = await runFixture(winterPark, fixture);

    expect(lifts).toHaveLength(24);
    expect(lifts.map((l) => l.name)).not.toContain("Cirque Sled");
    expect(lifts.map((l) => l.name)).not.toContain("Wild Spur Express Mid-Way Station");
    const inZone = (zone: string) => lifts.filter((l) => l.zone === zone).map((l) => l.name);
    expect(inZone("Mary Jane")).toEqual([
      "Challenger",
      "Galloping Goose",
      "Iron Horse",
      "Pony Express",
      "Sunnyside Express",
      "Super Gauge Express",
    ]);
    expect(inZone("Parsenn Bowl")).toEqual(["Panoramic Express"]);
    expect(inZone("Vasquez Ridge")).toEqual(["Wild Spur Express"]);
    expect(inZone("Eagle Wind")).toEqual(["Eagle Wind"]);
    expect(inZone("Winter Park")).toHaveLength(15);
  });

  it("stamps items with the feed's generation time and reads today's hours off the weekly schedule", async () => {
    const { lifts } = await runFixture(winterPark, fixture);

    expect(lifts.find((l) => l.name === "Challenger")).toEqual({
      resortSlug: "winter-park",
      sourceId: "77",
      name: "Challenger",
      status: "closed",
      raw: "closed",
      zone: "Mary Jane",
      hours: "9:00 AM - 4:00 PM",
      observedAt: feedTime,
    });
    expect(lifts.find((l) => l.name === "Meteor")).toMatchObject({
      status: "open",
      raw: "open_ski_ride_school_only",
    });
    expect(lifts.find((l) => l.name === "Meteor")?.hours).toBeUndefined();
  });

  it("reads trails with difficulty, grooming, and territory", async () => {
    const { trails } = await runFixture(winterPark, fixture);

    expect(trails).toHaveLength(172);
    expect(trails.filter((t) => t.zone === "Mary Jane")).toHaveLength(58);
    expect(trails.filter((t) => t.difficulty === "terrain-park")).toHaveLength(8);
    expect(trails.find((t) => t.name === "Larry Sale")).toMatchObject({
      status: "open",
      difficulty: "blue",
      groomed: true,
      zone: "Winter Park",
    });
    expect(trails.find((t) => t.name === "Sorensen Park")).toMatchObject({
      status: "open",
      raw: "open_ski_school_only",
    });
  });

  it("reads the snow report", async () => {
    const { snow } = await runFixture(winterPark, fixture);

    expect(snow).toEqual({
      resortSlug: "winter-park",
      new24h: 0,
      new48h: 2.5,
      new7d: 22.9,
      baseDepth: 45.7,
      seasonTotal: 73.7,
      surface: "Machine Groomed Packed Powder",
      openLifts: 2,
      totalLifts: 24,
      openTrails: 12,
      totalTrails: 172,
      openAcres: 81,
      observedAt: "2026-12-01T12:11:27.000Z",
    });
  });
});
