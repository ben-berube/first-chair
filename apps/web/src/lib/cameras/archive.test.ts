import { describe, expect, it } from "vitest";

import {
  archivedFrameUrl,
  frameKey,
  framePathname,
  nearestFrameIndex,
  parseFrameKey,
  toFrameInstant,
} from "./archive";

const MINUTE = 60_000;

describe("frame keys", () => {
  it("round-trips an instant through ISO 8601 basic format", () => {
    const at = new Date("2026-12-07T17:04:09.812Z");
    expect(frameKey(at)).toBe("20261207T170409Z");
    expect(parseFrameKey("20261207T170409Z")).toEqual(toFrameInstant(at));
  });

  it("rejects anything that isn't exactly a key", () => {
    for (const key of ["20261207T170409", "2026-12-07T17:04:09Z", "20261332T170409Z", "../x", ""]) {
      expect(parseFrameKey(key), key).toBeNull();
    }
  });

  it("files frames under cams/<slug>/<camId>/<iso>.jpg and serves them same-origin", () => {
    const camera = { resortSlug: "copper-mountain", id: "copper-mountain-union-peak" };
    const at = new Date("2026-12-07T17:00:00Z");
    expect(framePathname(camera, at)).toBe(
      "cams/copper-mountain/copper-mountain-union-peak/20261207T170000Z.jpg",
    );
    expect(archivedFrameUrl(camera.id, at)).toBe(
      "/api/cameras/copper-mountain-union-peak/frames/20261207T170000Z.jpg",
    );
  });
});

describe("nearestFrameIndex", () => {
  const base = Date.parse("2026-12-06T19:00:00Z");
  const times = [0, 10, 20, 60, 70].map((m) => base + m * MINUTE);

  it("finds the closest frame on either side", () => {
    expect(nearestFrameIndex(times, base + 12 * MINUTE)).toBe(1);
    expect(nearestFrameIndex(times, base + 18 * MINUTE)).toBe(2);
    expect(nearestFrameIndex(times, base + 70 * MINUTE)).toBe(4);
    expect(nearestFrameIndex(times, base - 5 * MINUTE)).toBe(0);
  });

  it("prefers the earlier frame on a tie", () => {
    expect(nearestFrameIndex(times, base + 40 * MINUTE)).toBe(2);
  });

  it("gives up beyond the window", () => {
    expect(nearestFrameIndex(times, base + 101 * MINUTE)).toBe(-1);
    expect(nearestFrameIndex(times, base - 31 * MINUTE)).toBe(-1);
    expect(nearestFrameIndex(times, base + 100 * MINUTE)).toBe(4);
    expect(nearestFrameIndex([], base)).toBe(-1);
    expect(nearestFrameIndex(times, base + 15 * MINUTE, 4 * MINUTE)).toBe(-1);
  });
});
