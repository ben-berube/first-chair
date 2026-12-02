import { describe, expect, it } from "vitest";

import { runFixture } from "../fixtures.ts";
import { eldora } from "./eldora.ts";
import { fixtureFor } from "./test-fixtures.ts";

const fixture = fixtureFor("eldora");

describe("eldora against its fixture", () => {
  it("reads the lifts by sector", async () => {
    const { lifts } = await runFixture(eldora, fixture);

    expect(lifts.map((l) => [l.name, l.status, l.zone])).toEqual([
      ["Caribou", "closed", "Little Hawk"],
      ["Little Hawk", "closed", "Little Hawk"],
      ["Sundance", "closed", "Little Hawk"],
      ["Corona", "closed", "Corona"],
      ["Alpenglow", "open", "Challenge Mountain"],
      ["Sunkid", "closed", "Little Hawk"],
      ["Indian Peaks", "closed", "Indian Peaks"],
      ["Race", "open", "Little Hawk"],
      ["EZ", "closed", "Little Hawk"],
      ["Tenderfoot", "closed", "Little Hawk"],
    ]);
    expect(lifts.find((l) => l.name === "Alpenglow")?.hours).toBe("9a-4p M–F / 8:30a–4p S/S");
  });

  it("keeps the alpine trails and leaves out the Nordic and uphill routes", async () => {
    const { trails } = await runFixture(eldora, fixture);

    expect(trails).toHaveLength(63);
    expect(
      trails.filter((t) => t.status === "open").map((t) => [t.name, t.difficulty, t.groomed]),
    ).toEqual([
      ["Windmill", "blue", true],
      ["Klondike", "blue", true],
      ["International", "blue", true],
      ["Hornblower", "blue", true],
      ["Sunkid", "green", true],
    ]);
  });

  it("reads the snow report", async () => {
    const { snow } = await runFixture(eldora, fixture);

    expect(snow).toEqual({
      resortSlug: "eldora",
      new24h: 0,
      new48h: 0,
      new7d: 20.3,
      baseDepth: 50.8,
      seasonTotal: 25.4,
      openLifts: 2,
      totalLifts: 10,
      openTrails: 5,
      totalTrails: 63,
      openAcres: 49,
      observedAt: "2026-12-01T12:13:53.000Z",
    });
  });
});
