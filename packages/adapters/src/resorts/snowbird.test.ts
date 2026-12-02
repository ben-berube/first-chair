import { describe, expect, it } from "vitest";

import { runFixture } from "../fixtures.ts";
import { powdrUrls } from "./powdr.ts";
import { snowbird } from "./snowbird.ts";
import { fixtureFor } from "./test-fixtures.ts";

const fixture = fixtureFor("snowbird");
const fetchedAt = "2026-12-02T12:00:00.000Z";

describe("snowbird against its fixture", () => {
  it("reads the same DOR API as Copper and Eldora", () => {
    expect(snowbird.source).toEqual({ format: "json", urls: powdrUrls("api.snowbird.com") });
  });

  it("lists the 14 winter lifts by area, the tram included", async () => {
    const { lifts } = await runFixture(snowbird, fixture);

    expect(lifts).toHaveLength(14);
    expect(lifts.filter((l) => l.status === "open").map((l) => l.name)).toEqual([
      "Aerial Tram",
      "Chickadee",
      "Little Cloud",
      "Gadzoom",
      "Wilbere",
    ]);
    expect(lifts.find((l) => l.name === "Aerial Tram")).toEqual({
      resortSlug: "snowbird",
      sourceId: "8f527037-58c4-4f80-abe1-b69d02c32b5f",
      name: "Aerial Tram",
      status: "open",
      raw: "open",
      zone: "Peruvian Gulch",
      hours: "9 am - 3:45 pm",
      observedAt: fetchedAt,
    });
  });

  it("reads alpine trails by area, leaving out the ones the report hides", async () => {
    const { trails } = await runFixture(snowbird, fixture);

    expect(trails).toHaveLength(150);
    expect(trails.filter((t) => t.status === "open")).toHaveLength(51);
    expect(trails.filter((t) => t.zone === "Mineral Basin")).toHaveLength(31);
    expect(trails.find((t) => t.name === "Adager")).toMatchObject({
      status: "open",
      zone: "Peruvian Gulch",
      difficulty: "black",
    });
  });

  it("reads the snow report", async () => {
    const { snow } = await runFixture(snowbird, fixture);

    expect(snow).toEqual({
      resortSlug: "snowbird",
      new24h: 0,
      new48h: 2.5,
      new7d: 12.7,
      baseDepth: 99.1,
      seasonTotal: 215.9,
      openLifts: 5,
      totalLifts: 14,
      openTrails: 51,
      totalTrails: 150,
      openAcres: 267,
      observedAt: "2026-12-02T12:30:00.000Z",
    });
  });
});
