import { describe, expect, it } from "vitest";

import { AdapterValidationError } from "../define.ts";
import { runFixture } from "../fixtures.ts";
import { jacksonHole } from "./jackson-hole.ts";
import { editedFixture, fixtureFor } from "./test-fixtures.ts";

const fixture = fixtureFor("jackson-hole");
const fetchedAt = "2026-12-02T12:00:00.000Z";

describe("jackson-hole against its fixture", () => {
  it("lists the 13 lifts the feed counts, 5 of them open", async () => {
    const { lifts } = await runFixture(jacksonHole, fixture);

    expect(lifts).toHaveLength(13);
    expect(lifts.filter((l) => l.status === "open").map((l) => l.name)).toEqual([
      "Teton Quad",
      "Sweetwater Gondola",
      "Apres Vous Quad",
      "Teewinot Quad",
      "Casper Quad",
    ]);
    expect(lifts.find((l) => l.name === "Aerial Tram")).toEqual({
      resortSlug: "jackson-hole",
      sourceId: "6057",
      name: "Aerial Tram",
      status: "closed",
      raw: "CLOSED",
      observedAt: fetchedAt,
    });
  });

  it("reads trails with difficulty and AM/PM grooming, skipping runs with no status", async () => {
    const { trails } = await runFixture(jacksonHole, fixture);

    expect(trails).toHaveLength(151);
    expect(trails.filter((t) => t.groomed)).toHaveLength(18);
    expect(trails.find((t) => t.name === "Easy Does It")).toEqual({
      resortSlug: "jackson-hole",
      sourceId: "6094",
      name: "Easy Does It",
      status: "open",
      raw: "OPEN",
      difficulty: "blue",
      groomed: true,
      observedAt: fetchedAt,
    });
    expect(trails.filter((t) => t.difficulty === "terrain-park").map((t) => t.name)).toEqual([
      "Bronco Terrain Park",
      "Stash Park - Ashley Ridge",
      "Stash Park - Campground",
      "Stash Park - Antelope Flats",
    ]);
    // Double blues are blue on the contract's scale.
    expect(trails.find((t) => t.name === "Nez Perce")?.difficulty).toBe("blue");
  });

  it("reads the snow report off the mid-mountain stake", async () => {
    const { snow } = await runFixture(jacksonHole, fixture);

    expect(snow).toEqual({
      resortSlug: "jackson-hole",
      new24h: 10.2,
      new48h: 22.9,
      baseDepth: 61,
      seasonTotal: 119.4,
      openLifts: 5,
      totalLifts: 13,
      openTrails: 28,
      totalTrails: 151,
      observedAt: "2026-12-02T13:00:00.000Z",
    });
  });

  it("falls back to the tram summit stake when mid-mountain reports nothing", async () => {
    const path = await editedFixture("jackson-hole", (feed) => {
      feed.snow.midMountain = null;
      feed.snow.tramSummit.totalSnowDepth = { value: "50" };
    });
    const { snow } = await runFixture(jacksonHole, path);
    expect(snow?.baseDepth).toBe(127);
  });
});

describe("Jackson Hole feed changes fail loudly", () => {
  it("names the field when a lift loses its status", async () => {
    const path = await editedFixture("jackson-hole", (feed) => {
      const key = Object.keys(feed.lifts)[4]!;
      delete feed.lifts[key].openingStatus;
    });
    const error = await runFixture(jacksonHole, path).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AdapterValidationError);
    expect((error as AdapterValidationError).stage).toBe("upstream");
    expect((error as Error).message).toMatch(/→ at lifts\.[\w-]+\.openingStatus/);
  });

  it("refuses a feed with no lifts", async () => {
    const path = await editedFixture("jackson-hole", (feed) => {
      feed.lifts = {};
    });
    await expect(runFixture(jacksonHole, path)).rejects.toThrow(
      "jackson-hole: all.json listed no lifts",
    );
  });

  it("refuses a report time without an offset", async () => {
    const path = await editedFixture("jackson-hole", (feed) => {
      feed.lastModified = "2026-12-02 06:00";
    });
    await expect(runFixture(jacksonHole, path)).rejects.toThrow(/→ at lastModified/);
  });
});
