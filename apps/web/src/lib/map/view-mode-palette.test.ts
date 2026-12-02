import { describe, expect, it } from "vitest";

import {
  FEATURE_PALETTE,
  LIFT_CASING,
  LIFT_COLOR,
  RUN_COLOR,
  runHalo,
  SELECTION_COLOR,
  STATION_FILL,
} from "./feature-style";
import { VIEW_MODES } from "./view-mode";
import { elevationDecoder } from "./wireframe-terrain";

describe("FEATURE_PALETTE", () => {
  it("keeps tactical exactly as runs and lifts looked before view modes", () => {
    const t = FEATURE_PALETTE.tactical;
    expect(t.run).toBe(RUN_COLOR);
    expect(t.runHalo).toBe(runHalo);
    expect(t.lift).toBe(LIFT_COLOR);
    expect(t.liftCasing).toBe(LIFT_CASING);
    expect(t.stationFill).toBe(STATION_FILL);
    expect(t.glow).toBe(false);
  });

  it("glows only in the wireframe", () => {
    expect(VIEW_MODES.filter((m) => FEATURE_PALETTE[m].glow)).toEqual(["wireframe"]);
  });

  it("never paints a feature in the cyan reserved for focus and the route", () => {
    const cyan = SELECTION_COLOR.slice(0, 3).join();
    for (const mode of VIEW_MODES) {
      const p = FEATURE_PALETTE[mode];
      const colors = [
        ...Object.values(p.run),
        p.lift,
        p.liftCasing,
        p.stationFill,
        p.stationLine,
        p.doubleBlackStripe,
        p.label.run,
        p.label.lift,
      ];
      for (const c of colors) expect(c.slice(0, 3).join()).not.toBe(cyan);
    }
  });

  it("inks alpine labels dark on light outlines, over the snow", () => {
    const { label } = FEATURE_PALETTE.alpine;
    const lum = (c: readonly number[]) => c[0]! + c[1]! + c[2]!;
    expect(lum(label.run)).toBeLessThan(lum(label.outline));
  });
});

describe("elevationDecoder", () => {
  const decode = (d: ReturnType<typeof elevationDecoder>, [r, g, b]: [number, number, number]) =>
    r * d.rScaler + g * d.gScaler + b * d.bScaler + d.offset;

  it("decodes Terrarium and Mapbox pixels to meters", () => {
    // 1000 m: Terrarium (r*256 + g + b/256) - 32768; Mapbox (r*65536 + g*256 + b) * 0.1 - 10000.
    expect(decode(elevationDecoder("terrarium", 1), [131, 232, 0])).toBeCloseTo(1000);
    expect(decode(elevationDecoder("mapbox", 1), [1, 173, 176])).toBeCloseTo(1000);
  });

  it("scales by the terrain exaggeration, then lifts without exaggerating the lift", () => {
    expect(decode(elevationDecoder("terrarium", 1.3, 20), [131, 232, 0])).toBeCloseTo(1320);
  });
});
