import { describe, expect, it } from "vitest";

import { AdapterValidationError, sourceUrls } from "../define.ts";
import { runFixture } from "../fixtures.ts";
import { bigSky } from "./big-sky.ts";
import { editedFixture, fixtureFor } from "./test-fixtures.ts";

const fixture = fixtureFor("big-sky");
const fetchedAt = "2026-12-02T12:00:00.000Z";

describe("big-sky against its fixture", () => {
  it("reads the ReportPal feed on the www host", () => {
    expect(sourceUrls(bigSky.source!)).toEqual({
      body: "https://www.bigskyresort.com/api/reportpal?resortName=bs&useReportPal=true",
    });
  });

  it("lists all 40 lifts by area, counting the scenic-only tram as open like the resort does", async () => {
    const { lifts } = await runFixture(bigSky, fixture);

    expect(lifts).toHaveLength(40);
    expect(lifts.filter((l) => l.status === "open")).toHaveLength(11);
    expect(lifts.filter((l) => l.zone === "Spanish Peaks Area")).toHaveLength(9);
    expect(lifts.find((l) => l.name === "Lone Peak Tram")).toEqual({
      resortSlug: "big-sky",
      sourceId: "1722",
      name: "Lone Peak Tram",
      status: "open",
      raw: "Scenic Only",
      zone: "Lone Peak Area",
      hours: "09:30 - 15:00",
      observedAt: fetchedAt,
    });
    expect(lifts.find((l) => l.name === "Swift Current 6")).toMatchObject({
      status: "open",
      hours: "09:00 - 16:00",
    });
  });

  it("reads trails and terrain parks, with ids scoped to their area", async () => {
    const { trails } = await runFixture(bigSky, fixture);

    expect(trails).toHaveLength(324);
    expect(trails.filter((t) => t.difficulty === "terrain-park").map((t) => t.name)).toEqual([
      "Cowpoke Park",
      "Explorer Park",
      "Wolf Pup Park",
      "Plain Jane Park",
      "The Cache",
      "Swifty Park",
    ]);
    // The feed gives Headwaters Bowl and White Magic the same id.
    expect(
      trails.filter((t) => t.sourceId.endsWith("/11711")).map((t) => [t.sourceId, t.name]),
    ).toEqual([
      ["Headwaters Area/11711", "Headwaters Bowl"],
      ["Swift Current Area/11711", "White Magic"],
    ]);
    expect(trails.find((t) => t.name === "White Magic")?.difficulty).toBe("black");
    expect(trails.find((t) => t.name === "Headwaters Bowl")?.difficulty).toBe("double-black");
  });

  it("keeps runs with a blank status as unknown", async () => {
    const { trails } = await runFixture(bigSky, fixture);

    expect(trails.filter((t) => t.status === "unknown")).toHaveLength(5);
    expect(trails.find((t) => t.name === "Taylor's Trees")).toEqual({
      resortSlug: "big-sky",
      sourceId: "Explorer Area/11411",
      name: "Taylor's Trees",
      status: "unknown",
      zone: "Explorer Area",
      difficulty: "black",
      groomed: false,
      observedAt: fetchedAt,
    });
  });

  it("reads the snow report and open acres", async () => {
    const { snow } = await runFixture(bigSky, fixture);

    expect(snow).toEqual({
      resortSlug: "big-sky",
      new24h: 5.1,
      new48h: 5.1,
      new7d: 30.5,
      baseDepth: 53.3,
      openLifts: 11,
      totalLifts: 40,
      openTrails: 35,
      totalTrails: 324,
      openAcres: 754,
      observedAt: fetchedAt,
    });
  });
});

describe("ReportPal status words and waits", () => {
  it("maps lift statuses and reads wait times given as numbers or strings", async () => {
    const words = ["Open", "On Hold", "Scenic Only", "Closed", "Expected", "Mystery"];
    const waits = [5, "12", "", null, -1, 2.5];
    const path = await editedFixture("big-sky", (feed) => {
      const lifts = feed.facilities.areas.area.flatMap(
        (a: { lifts?: { lift?: unknown[] } }) => a.lifts?.lift ?? [],
      );
      words.forEach((word, i) => {
        lifts[i].status = word;
        lifts[i].skierWaitTime = waits[i];
      });
    });

    const { lifts } = await runFixture(bigSky, path);
    expect(lifts.slice(0, words.length).map((l) => [l.raw, l.status, l.waitMinutes])).toEqual([
      ["Open", "open", 5],
      ["On Hold", "hold", 12],
      ["Scenic Only", "open", undefined],
      ["Closed", "closed", undefined],
      ["Expected", "scheduled", undefined],
      ["Mystery", "unknown", undefined],
    ]);
  });
});

describe("ReportPal feed changes fail loudly", () => {
  it("names the field when a lift loses its status", async () => {
    const path = await editedFixture("big-sky", (feed) => {
      delete feed.facilities.areas.area[3].lifts.lift[0].status;
    });
    const error = await runFixture(bigSky, path).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AdapterValidationError);
    expect((error as AdapterValidationError).stage).toBe("upstream");
    expect((error as Error).message).toContain(
      "→ at facilities.areas.area[3].lifts.lift[0].status",
    );
  });

  it("refuses a feed whose areas hold no lifts", async () => {
    const path = await editedFixture("big-sky", (feed) => {
      for (const area of feed.facilities.areas.area) delete area.lifts;
    });
    await expect(runFixture(bigSky, path)).rejects.toThrow(
      "big-sky: the ReportPal feed listed no lifts",
    );
  });

  it("refuses a feed without its snow report location", async () => {
    const path = await editedFixture("big-sky", (feed) => {
      feed.currentConditions.resortLocations.location = [];
    });
    await expect(runFixture(bigSky, path)).rejects.toThrow(
      /→ at currentConditions\.resortLocations\.location/,
    );
  });
});
