import { CameraPoseSchema } from "@firstchair/resorts";
import { describe, expect, it } from "vitest";

import { headingLabel, normalizeBearing, poseKey, toPose } from "./pose";

describe("normalizeBearing", () => {
  it.each([
    [0, 0],
    [195, 195],
    [-165, 195],
    [360, 0],
    [725, 5],
    [-0.01, 0],
  ])("%d -> %d", (input, expected) => {
    expect(normalizeBearing(input)).toBeCloseTo(expected, 5);
  });
});

describe("toPose", () => {
  it("converts a MapLibre camera into a registry-valid pose", () => {
    const pose = toPose({
      center: { lng: -106.151461234, lat: 39.485271234 },
      zoom: 14.00321,
      pitch: 59.96,
      bearing: -165.04,
    });
    expect(pose).toEqual({ center: [-106.15146, 39.48527], zoom: 14, pitch: 60, bearing: 195 });
    expect(CameraPoseSchema.safeParse(pose).success).toBe(true);
  });

  it("never produces a bearing of 360", () => {
    const pose = toPose({ center: { lng: 0, lat: 0 }, zoom: 1, pitch: 0, bearing: -0.01 });
    expect(pose.bearing).toBe(0);
    expect(CameraPoseSchema.safeParse(pose).success).toBe(true);
  });
});

describe("poseKey", () => {
  it("is equal for equal poses and differs otherwise", () => {
    const a = { center: [1, 2] as [number, number], zoom: 3, pitch: 4, bearing: 5 };
    expect(poseKey(a)).toBe(poseKey({ ...a, center: [1, 2] }));
    expect(poseKey(a)).not.toBe(poseKey({ ...a, bearing: 6 }));
  });
});

describe("headingLabel", () => {
  it.each([
    [0, "N 000°"],
    [312, "NW 312°"],
    [-165, "S 195°"],
    [44, "NE 044°"],
    [359.7, "N 000°"],
  ])("%d -> %s", (bearing, label) => {
    expect(headingLabel(bearing)).toBe(label);
  });
});
