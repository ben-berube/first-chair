import { describe, expect, it } from "vitest";

import { AdapterValidationError } from "../define.ts";
import { runFixture } from "../fixtures.ts";
import { copperMountain } from "./copper-mountain.ts";
import { powdrUrls } from "./powdr.ts";
import { editedFixture } from "./test-fixtures.ts";

const SLUG = "copper-mountain";

describe("Powdr DOR API", () => {
  it("requests the lift-trail report and the snow reports", () => {
    expect(copperMountain.source).toEqual({
      format: "json",
      urls: powdrUrls("api.coppercolorado.com"),
    });
  });

  it("maps each upstream status onto the contract and keeps the original in raw", async () => {
    const words = [
      "open",
      "on_hold",
      "wind_hold",
      "delayed",
      "expected",
      "scheduled",
      "closed",
      "mystery",
    ];
    const path = await editedFixture(SLUG, (feed) => {
      words.forEach((word, i) => (feed.report.lift[i].status = word));
    });

    const { lifts } = await runFixture(copperMountain, path);
    expect(lifts.slice(0, words.length).map((l) => [l.raw, l.status])).toEqual([
      ["open", "open"],
      ["on_hold", "hold"],
      ["wind_hold", "hold"],
      ["delayed", "hold"],
      ["expected", "scheduled"],
      ["scheduled", "scheduled"],
      ["closed", "closed"],
      ["mystery", "unknown"],
    ]);
  });

  it("uses the newest primary snow report whatever order the API returns", async () => {
    const path = await editedFixture(SLUG, (feed) => {
      feed.snow.reverse();
    });
    const { snow } = await runFixture(copperMountain, path);
    expect(snow?.observedAt).toBe("2026-12-01T12:00:00.000Z");
  });

  it("keeps centimeter reports in centimeters", async () => {
    const path = await editedFixture(SLUG, (feed) => {
      Object.assign(feed.snow[0], { unit_of_measurement: "cm", base_depth: 46 });
      feed.snow[0].computed["24_hour"] = 12;
    });
    const { snow } = await runFixture(copperMountain, path);
    expect(snow).toMatchObject({ baseDepth: 46, new24h: 12 });
  });
});

describe("Powdr feed changes fail loudly", () => {
  it("names the field when the lift list is renamed", async () => {
    const path = await editedFixture(SLUG, (feed) => {
      feed.report.lifts = feed.report.lift;
      delete feed.report.lift;
    });
    const error = await runFixture(copperMountain, path).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AdapterValidationError);
    expect((error as Error).message).toContain("→ at report.lift");
  });

  it("refuses an empty snow report list instead of dropping the snow report", async () => {
    const path = await editedFixture(SLUG, (feed) => {
      feed.snow = [];
    });
    await expect(runFixture(copperMountain, path)).rejects.toThrow(/→ at snow/);
  });

  it("refuses a report with no winter lifts", async () => {
    const path = await editedFixture(SLUG, (feed) => {
      for (const lift of feed.report.lift) lift.season = "summer";
    });
    await expect(runFixture(copperMountain, path)).rejects.toThrow(
      "copper-mountain: the lift-trail report listed no winter lifts",
    );
  });

  it("refuses a snow report date in a new format", async () => {
    const path = await editedFixture(SLUG, (feed) => {
      for (const report of feed.snow) report.date = "December 1, 2026";
    });
    await expect(runFixture(copperMountain, path)).rejects.toThrow(/unrecognized local time/);
  });
});
