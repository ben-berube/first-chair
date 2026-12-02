import { describe, expect, it } from "vitest";

import { AdapterValidationError } from "../define.ts";
import { runFixture } from "../fixtures.ts";
import { feedNumber } from "./mtnpowder.ts";
import { editedFixture } from "./test-fixtures.ts";
import { winterPark } from "./winter-park.ts";

const SLUG = "winter-park";

describe("feedNumber", () => {
  it.each([
    ["18", 18],
    [" 7.5 ", 7.5],
    [12, 12],
    ["--", undefined],
    ["", undefined],
    ["9 - 18", undefined],
    [null, undefined],
    [-1, undefined],
  ])("%j -> %j", (input, expected) => {
    expect(feedNumber(input)).toBe(expected);
  });
});

describe("MountainPowder status words", () => {
  it("maps each upstream status onto the contract and keeps the original in raw", async () => {
    const words = [
      "open",
      "open_ski_ride_school_only",
      "wind_hold",
      "mechanical_hold",
      "delayed",
      "expected",
      "scheduled",
      "closed",
      "closed_for_season",
      "mystery",
    ];
    const path = await editedFixture(SLUG, (feed) => {
      const base = feed.MountainAreas.find((a: { Name: string }) => a.Name === "Winter Park");
      words.forEach((word, i) => (base.Lifts[i].StatusEnglish = word));
    });

    const { lifts } = await runFixture(winterPark, path);
    const base = lifts.filter((l) => l.zone === "Winter Park").slice(0, words.length);
    expect(base.map((l) => [l.raw, l.status])).toEqual([
      ["open", "open"],
      ["open_ski_ride_school_only", "open"],
      ["wind_hold", "hold"],
      ["mechanical_hold", "hold"],
      ["delayed", "hold"],
      ["expected", "scheduled"],
      ["scheduled", "scheduled"],
      ["closed", "closed"],
      ["closed_for_season", "closed"],
      ["mystery", "unknown"],
    ]);
  });
});

describe("MountainPowder feed changes fail loudly", () => {
  it("names the field when a lift loses its status", async () => {
    const path = await editedFixture(SLUG, (feed) => {
      delete feed.MountainAreas[0].Lifts[2].StatusEnglish;
    });
    const error = await runFixture(winterPark, path).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AdapterValidationError);
    expect((error as AdapterValidationError).stage).toBe("upstream");
    expect((error as Error).message).toContain("→ at MountainAreas[0].Lifts[2].StatusEnglish");
  });

  it("refuses a feed with no mountain areas instead of returning empty lists", async () => {
    const path = await editedFixture(SLUG, (feed) => {
      feed.MountainAreas = [];
    });
    await expect(runFixture(winterPark, path)).rejects.toThrow(/→ at MountainAreas/);
  });

  it("refuses a feed whose areas hold no lifts", async () => {
    const path = await editedFixture(SLUG, (feed) => {
      for (const area of feed.MountainAreas) area.Lifts = [];
    });
    await expect(runFixture(winterPark, path)).rejects.toThrow(
      "winter-park: the MountainPowder feed listed no lifts",
    );
  });

  it("refuses a timestamp in a new format", async () => {
    const path = await editedFixture(SLUG, (feed) => {
      feed.LastUpdate = "Dec 1, 2026 6:22 PM";
    });
    await expect(runFixture(winterPark, path)).rejects.toThrow(/→ at LastUpdate/);
  });
});
