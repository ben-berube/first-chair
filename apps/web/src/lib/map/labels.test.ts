import { describe, expect, it } from "vitest";

import type { DrapedLabel } from "./drape";
import { declutterLabels, labelBox, LABEL_SIZE } from "./labels";
import type { ResortFeature } from "./resort-features";

const feature = (kind: "run" | "lift") => ({ kind }) as ResortFeature;

const label = (text: string, kind: "run" | "lift", priority: number, x: number, y: number) => ({
  label: { feature: feature(kind), text, position: [0, 0, 0], priority } as DrapedLabel,
  at: { x, y },
});

function declutter(items: ReturnType<typeof label>[], viewport = { width: 800, height: 600 }) {
  const at = new Map(items.map((i) => [i.label, i.at]));
  return declutterLabels(
    items.map((i) => i.label),
    (l) => at.get(l) ?? null,
    viewport,
  ).map((l) => l.text);
}

describe("labelBox", () => {
  it("sizes lift labels larger than run labels", () => {
    const lift = labelBox(label("Eagle", "lift", 1, 100, 100).label, { x: 100, y: 100 });
    const run = labelBox(label("Eagle", "run", 1, 100, 100).label, { x: 100, y: 100 });
    expect(LABEL_SIZE.lift).toBeGreaterThan(LABEL_SIZE.run);
    expect(lift.x1 - lift.x0).toBeGreaterThan(run.x1 - run.x0);
    expect((lift.x0 + lift.x1) / 2).toBe(100);
  });
});

describe("declutterLabels", () => {
  it("keeps the higher-priority label where two overlap", () => {
    expect(
      declutter([
        label("Andy's Encore", "run", 50, 400, 300),
        label("Super Bee", "lift", 1100, 410, 302),
      ]),
    ).toEqual(["Super Bee"]);
  });

  it("keeps labels that don't overlap, highest priority first", () => {
    expect(
      declutter([
        label("Main Vein", "run", 20, 100, 100),
        label("Storm King", "lift", 1050, 600, 400),
      ]),
    ).toEqual(["Storm King", "Main Vein"]);
  });

  it("drops labels off screen or behind the camera", () => {
    const behind = label("Hidden", "run", 999, 0, 0);
    const at = new Map([[behind.label, null]]);
    expect(
      declutter([label("Left", "run", 10, -5, 100), label("Low", "run", 10, 100, 700)]),
    ).toEqual([]);
    expect(
      declutterLabels([behind.label], (l) => at.get(l) ?? null, { width: 800, height: 600 }),
    ).toEqual([]);
  });
});
