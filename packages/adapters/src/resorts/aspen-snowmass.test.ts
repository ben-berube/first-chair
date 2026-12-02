import { describe, expect, it } from "vitest";

import { AdapterValidationError } from "../define.ts";
import { runFixture } from "../fixtures.ts";
import { aspenHighlands } from "./aspen-highlands.ts";
import { aspenMountain } from "./aspen-mountain.ts";
import { aspenReportTimeToIso, aspenSnowmassUrls } from "./aspen-snowmass.ts";
import { buttermilk } from "./buttermilk.ts";
import { snowmass } from "./snowmass.ts";
import { editedFixture, fixtureFor } from "./test-fixtures.ts";

const fetchedAt = "2026-12-02T12:00:00.000Z";
const reportedAt = "2026-12-02T19:37:00.000Z";

describe("aspenReportTimeToIso", () => {
  it.each([
    ["12:37 PM Dec 02, 2026", "2026-12-02T19:37:00.000Z"],
    ["12:05 AM Jan 1, 2027", "2027-01-01T07:05:00.000Z"],
    ["6:30 AM Apr 12, 2027", "2027-04-12T12:30:00.000Z"],
  ])("%s -> %s", (input, expected) => {
    expect(aspenReportTimeToIso(input)).toBe(expected);
  });
});

describe("the four Aspen Snowmass mountains", () => {
  it("each read their own three feeds", () => {
    expect(aspenSnowmassUrls("Buttermilk")).toEqual({
      lifts: "https://www.aspensnowmass.com/AspenSnowmass/LiftStatus/Feed?mountain=Buttermilk",
      snow: "https://www.aspensnowmass.com/AspenSnowmass/SnowReport/Feed?mountain=Buttermilk",
      grooming:
        "https://www.aspensnowmass.com/AspenSnowmass/GroomingReport/Feed?mountain=Buttermilk",
    });
  });

  it.each([
    ["aspen-mountain", aspenMountain, 2, 6],
    ["aspen-highlands", aspenHighlands, 0, 5],
    ["buttermilk", buttermilk, 0, 5],
    ["snowmass", snowmass, 5, 20],
  ] as const)("%s matches the resort's own lift count", async (_, adapter, open, total) => {
    const { snow } = await runFixture(adapter, fixtureFor(adapter.slug));
    expect([snow?.openLifts, snow?.totalLifts]).toEqual([open, total]);
  });
});

describe("aspen-mountain against its fixture", () => {
  const fixture = fixtureFor("aspen-mountain");

  it("reads lifts with their area and hours", async () => {
    const { lifts } = await runFixture(aspenMountain, fixture);

    expect(lifts.map((l) => [l.name, l.status])).toEqual([
      ["Hero's", "closed"],
      ["Nell Bell", "closed"],
      ["Silver Queen Gondola", "open"],
      ["Ajax Express", "open"],
      ["F.I.S.", "closed"],
      ["Ruthies", "closed"],
    ]);
    expect(lifts.find((l) => l.name === "Silver Queen Gondola")).toEqual({
      resortSlug: "aspen-mountain",
      sourceId: "Silver Queen Gondola",
      name: "Silver Queen Gondola",
      status: "open",
      raw: "Open",
      zone: "Lower Mountain",
      hours: "9:00 AM - 3:30 PM",
      observedAt: fetchedAt,
    });
  });

  it("reads trails from the grooming report, keeping each segment of a split run", async () => {
    const { trails } = await runFixture(aspenMountain, fixture);

    expect(trails).toHaveLength(139);
    expect(trails.filter((t) => t.status === "open")).toHaveLength(8);
    expect(trails.find((t) => t.name === "Deer Park")).toEqual({
      resortSlug: "aspen-mountain",
      sourceId: "Ajax Express/Deer Park",
      name: "Deer Park",
      status: "open",
      zone: "Ajax Express",
      difficulty: "blue",
      groomed: true,
      observedAt: fetchedAt,
    });
    // Jim's is listed twice under Hero's: an intermediate segment, then an expert one.
    expect(trails.filter((t) => t.name === "Jim's").map((t) => [t.sourceId, t.difficulty])).toEqual(
      [
        ["Hero's/Jim's", "blue"],
        ["Hero's/Jim's (expert)", "double-black"],
      ],
    );
  });

  it("reads the snow report in centimeters at the report's own time", async () => {
    const { snow } = await runFixture(aspenMountain, fixture);

    expect(snow).toEqual({
      resortSlug: "aspen-mountain",
      new24h: 0,
      new48h: 0,
      new7d: 7.6,
      baseDepth: 35.6,
      openLifts: 2,
      totalLifts: 6,
      openTrails: 8,
      totalTrails: 139,
      openAcres: 104,
      observedAt: reportedAt,
    });
  });
});

describe("aspen-highlands against its fixture", () => {
  it("drops the 0:00 - 0:00 placeholder hours of a closed mountain", async () => {
    const { lifts, trails } = await runFixture(aspenHighlands, fixtureFor("aspen-highlands"));

    expect(lifts.map((l) => l.name)).toEqual([
      "Exhibition",
      "Thunderbowl",
      "Cloud Nine",
      "Deep Temerity",
      "Loge Peak",
    ]);
    expect(lifts.every((l) => l.status === "closed" && l.hours === undefined)).toBe(true);
    expect(trails).toHaveLength(124);
    expect(trails.filter((t) => t.zone === "Highland Bowl")).toHaveLength(28);
  });
});

describe("buttermilk against its fixture", () => {
  it("reads lifts, trails with parks, and the snow report", async () => {
    const { lifts, trails, snow } = await runFixture(buttermilk, fixtureFor("buttermilk"));

    expect(lifts).toHaveLength(5);
    expect(lifts.find((l) => l.name === "Tiehack Express")?.zone).toBe("Tiehack");
    expect(trails).toHaveLength(49);
    expect(trails.filter((t) => t.difficulty === "terrain-park")).toHaveLength(11);
    expect(trails.filter((t) => t.name === "Ridge Trail").map((t) => t.sourceId)).toEqual([
      "Main/Ridge Trail",
      "Main/Ridge Trail (intermediate)",
    ]);
    expect(snow).toMatchObject({ new7d: 5.1, baseDepth: 0, openAcres: 0 });
  });
});

describe("snowmass against its fixture", () => {
  const fixture = fixtureFor("snowmass");

  it("reads all twenty lifts, carpets included", async () => {
    const { lifts } = await runFixture(snowmass, fixture);

    expect(lifts.filter((l) => l.status === "open").map((l) => l.name)).toEqual([
      "Sky Cab Gondola",
      "Village Express",
      "Elk Camp Gondola",
      "Meadows Carpet",
      "Meadows Chairlift",
    ]);
    expect(lifts.filter((l) => l.zone === "Elk Camp")).toHaveLength(7);
  });

  it("leaves uphill routes out of the trails", async () => {
    const { trails, snow } = await runFixture(snowmass, fixture);

    expect(trails).toHaveLength(130);
    expect(trails.map((t) => t.zone)).not.toContain("Uphill Routes");
    expect(trails.find((t) => t.name === "Fanny Hill")).toMatchObject({
      status: "open",
      difficulty: "green",
      groomed: true,
    });
    expect(snow).toMatchObject({ baseDepth: 48.3, openAcres: 84, openTrails: 5 });
  });
});

describe("Aspen Snowmass feed changes fail loudly", () => {
  it("names the field when a lift loses its status", async () => {
    const path = await editedFixture("snowmass", (feed) => {
      delete feed.lifts.liftStatuses[3].status;
    });
    const error = await runFixture(snowmass, path).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AdapterValidationError);
    expect((error as AdapterValidationError).stage).toBe("upstream");
    expect((error as Error).message).toContain("→ at lifts.liftStatuses[3].status");
  });

  it("refuses an empty lift list", async () => {
    const path = await editedFixture("snowmass", (feed) => {
      feed.lifts.liftStatuses = [];
    });
    await expect(runFixture(snowmass, path)).rejects.toThrow(/→ at lifts\.liftStatuses/);
  });

  it("refuses a grooming report with no trails", async () => {
    const path = await editedFixture("snowmass", (feed) => {
      for (const area of feed.grooming.areas) area.trails = [];
    });
    await expect(runFixture(snowmass, path)).rejects.toThrow(
      "snowmass: the grooming report listed no trails",
    );
  });

  it("refuses a report time in a new format", async () => {
    const path = await editedFixture("snowmass", (feed) => {
      feed.snow.lastUpdated = "2026-12-02T12:37:00";
    });
    await expect(runFixture(snowmass, path)).rejects.toThrow(/→ at snow\.lastUpdated/);
  });
});
