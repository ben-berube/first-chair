import { describe, expect, it } from "vitest";

import { runFixture } from "../fixtures.ts";
import { mammothMountain } from "./mammoth-mountain.ts";
import { fixtureFor } from "./test-fixtures.ts";

const fixture = fixtureFor("mammoth-mountain");

describe("mammoth-mountain against its fixture", () => {
  it("lists the 25 lifts by lodge, keeping delays and weather holds as holds", async () => {
    const { lifts } = await runFixture(mammothMountain, fixture);

    expect(lifts).toHaveLength(25);
    expect(new Set(lifts.map((l) => l.zone))).toEqual(
      new Set(["Main Lodge", "Canyon Lodge", "Eagle Lodge"]),
    );
    expect(lifts.filter((l) => l.status === "open")).toHaveLength(14);
    expect(lifts.filter((l) => l.status === "hold").map((l) => [l.name, l.raw])).toEqual([
      ["Face Lift Express 3", "delayed"],
      ["Chair 14", "weather_hold"],
      ["Chair 23", "weather_hold"],
      ["Panorama Upper", "weather_hold"],
      ["High 5 Express", "delayed"],
    ]);
    expect(lifts.find((l) => l.name === "Chair 23")).toEqual({
      resortSlug: "mammoth-mountain",
      sourceId: "796",
      name: "Chair 23",
      status: "hold",
      raw: "weather_hold",
      zone: "Main Lodge",
      observedAt: "2026-12-02T19:44:40.000Z",
    });
  });

  it("reads ski trails, with unpatrolled terrain as unknown", async () => {
    const { trails } = await runFixture(mammothMountain, fixture);

    expect(trails).toHaveLength(184);
    expect(trails.filter((t) => t.status === "open")).toHaveLength(103);
    expect(trails.filter((t) => t.difficulty === "terrain-park")).toHaveLength(12);
    expect(trails.find((t) => t.name === "Avalanche Chutes")).toMatchObject({
      status: "unknown",
      raw: "not_patrolled",
      difficulty: "double-black",
      zone: "Canyon Lodge",
    });
  });

  it("reads the snow report", async () => {
    const { snow } = await runFixture(mammothMountain, fixture);

    expect(snow).toEqual({
      resortSlug: "mammoth-mountain",
      new24h: 5.1,
      new48h: 22.9,
      baseDepth: 88.9,
      seasonTotal: 157.5,
      surface: "Fresh Powder",
      openLifts: 14,
      totalLifts: 25,
      openTrails: 103,
      totalTrails: 184,
      openAcres: 1700,
      observedAt: "2026-12-02T18:03:08.000Z",
    });
  });
});
