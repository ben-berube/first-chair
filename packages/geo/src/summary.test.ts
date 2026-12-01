import { describe, expect, it } from "vitest";
import { summarizeResort } from "./summary.ts";
import { COPPER_CENTER, lift, offset, run, skiArea, square } from "./test-fixtures.ts";

describe("summarizeResort", () => {
  it("counts runs by difficulty and lifts by type, with vertical and bounds", () => {
    const area = skiArea("copper", "Copper Mountain", square(COPPER_CENTER, 2));
    const top = [...offset(COPPER_CENTER, 0, -1), 3700];
    const bottom = [...offset(COPPER_CENTER, 0, 1), 2960];
    const summary = summarizeResort({
      slug: "copper-mountain",
      build: "20261201T005514Z",
      skiAreas: [area],
      runs: [
        run("a", [top, bottom], [area], { difficulty: "easy" }),
        run("b", [top, bottom], [area], { difficulty: "advanced" }),
        run("c", [top, bottom], [area], { difficulty: "easy" }),
        run("d", [top, bottom], [area], { difficulty: null }),
      ],
      lifts: [
        lift("l1", [bottom, top], [area]),
        lift("l2", [bottom, top], [area], { liftType: "gondola" }),
      ],
    });
    expect(summary.runs).toEqual({
      total: 4,
      byDifficulty: { easy: 2, advanced: 1, unknown: 1 },
      lengthKm: 8,
    });
    expect(summary.lifts).toEqual({ total: 2, byType: { chair_lift: 1, gondola: 1 }, lengthKm: 4 });
    expect(summary.elevation).toEqual({ min: 2960, max: 3700, vertical: 740 });
    expect(summary.skiAreas).toEqual([{ id: "copper", name: "Copper Mountain" }]);
    const [w, s, e, n] = summary.bbox!;
    expect(w).toBeLessThan(COPPER_CENTER[0]!);
    expect(e).toBeGreaterThan(COPPER_CENTER[0]!);
    expect(s).toBeLessThan(COPPER_CENTER[1]!);
    expect(n).toBeGreaterThan(COPPER_CENTER[1]!);
  });

  it("reports nulls for a resort with no terrain", () => {
    const summary = summarizeResort({ slug: "x", build: "b", skiAreas: [], runs: [], lifts: [] });
    expect(summary.elevation).toEqual({ min: null, max: null, vertical: null });
    expect(summary.bbox).toBeNull();
  });
});
