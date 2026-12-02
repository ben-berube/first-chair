import { describe, expect, it } from "vitest";

import { trailClearings, treePattern } from "./alpine";
import type { ResortFeatures, ResortRun } from "./resort-features";

const run = (id: string, lines: ResortRun["lines"], lengthM: number | null): ResortRun =>
  ({ id, lines, lengthM }) as ResortRun;

describe("trailClearings", () => {
  it("is empty without features", () => {
    expect(trailClearings(null)).toEqual({ type: "FeatureCollection", features: [] });
  });

  it("cuts area runs as polygons and the rest as lines", () => {
    const ring = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 0],
    ];
    const features = {
      runs: [
        run(
          "piste",
          [
            [
              [0, 0],
              [0, 1],
            ],
          ],
          120,
        ),
        run("bowl", [ring], null),
        run(
          "stub",
          [
            [
              [0, 0],
              [1, 1],
            ],
          ],
          null,
        ),
      ],
      lifts: [],
    } as unknown as ResortFeatures;
    const out = trailClearings(features).features;
    expect(out.map((f) => [f.properties.id, f.geometry.type])).toEqual([
      ["piste", "LineString"],
      ["bowl", "Polygon"],
      ["stub", "LineString"],
    ]);
    expect(out[1]!.geometry.coordinates).toEqual([ring]);
  });
});

describe("treePattern", () => {
  it("is deterministic", () => {
    expect(treePattern().data).toEqual(treePattern().data);
    expect(treePattern({ seed: 8 }).data).not.toEqual(treePattern().data);
  });

  it("scales for high-density screens", () => {
    const p = treePattern({ scale: 2 });
    expect([p.width, p.height]).toEqual([192, 192]);
    expect(p.data).toHaveLength(192 * 192 * 4);
  });

  it("leaves snow showing between dark green trees", () => {
    const { data } = treePattern();
    let clear = 0;
    let greenest = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) clear++;
      else if (data[i + 3]! > 200 && data[i + 1]! > data[i]! && data[i + 1]! > data[i + 2]!)
        greenest++;
    }
    const pixels = data.length / 4;
    expect(clear / pixels).toBeGreaterThan(0.2);
    expect(greenest / pixels).toBeGreaterThan(0.1);
  });
});
