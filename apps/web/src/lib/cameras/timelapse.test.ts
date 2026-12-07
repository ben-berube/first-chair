import { describe, expect, it, vi } from "vitest";

import { formatFrameDateTime } from "./frame";
import { createFramePreloader } from "./frame-preloader";
import { neighbours, resolveTimelapse, timelapseTarget } from "./timelapse";

const MIN = 60_000;
const now = Date.parse("2026-12-01T17:00:00Z");

describe("timelapseTarget", () => {
  it("is live at the present and in the forecast, and the timeline's moment once it is past", () => {
    expect(timelapseTarget(now, now, null)).toBeNull();
    expect(timelapseTarget(now - 5 * MIN, now, null)).toBeNull();
    expect(timelapseTarget(now + 6 * 60 * MIN, now, null)).toBeNull();
    expect(timelapseTarget(now - 22 * 60 * MIN + 20_000, now, null)).toBe(now - 22 * 60 * MIN);
  });

  it("follows the viewer's own scrub over the timeline", () => {
    expect(timelapseTarget(now, now, now - 3 * 60 * MIN)).toBe(now - 3 * 60 * MIN);
    expect(timelapseTarget(now - 48 * 60 * MIN, now, now - 60 * MIN)).toBe(now - 60 * MIN);
  });
});

describe("resolveTimelapse", () => {
  const times = [0, 10, 20, 90].map((m) => now + m * MIN);

  it("picks the nearest frame within 30 minutes, else says it missed", () => {
    expect(resolveTimelapse(times, null)).toEqual({ kind: "live" });
    expect(resolveTimelapse(times, now + 12 * MIN)).toMatchObject({ kind: "frame", index: 1 });
    expect(resolveTimelapse(times, now + 55 * MIN)).toEqual({
      kind: "miss",
      target: now + 55 * MIN,
    });
    expect(resolveTimelapse([], now)).toEqual({ kind: "miss", target: now });
  });

  it("prefetches ahead of playback more than behind it", () => {
    expect(neighbours(5, 8, 3, 2)).toEqual([6, 7, 4, 3]);
    expect(neighbours(0, 1)).toEqual([]);
  });
});

describe("createFramePreloader", () => {
  it("loads each frame once, forgets the least recently used, and retries failures", async () => {
    const load = vi.fn(async (url: string) => {
      if (url === "bad") throw new Error("404");
    });
    const preloader = createFramePreloader(load, 2);
    await preloader.load("a");
    await preloader.load("a");
    await preloader.load("b");
    await preloader.load("a");
    await preloader.load("c");
    expect(preloader.has("a")).toBe(true);
    expect(preloader.has("b")).toBe(false);
    expect(load.mock.calls.map(([u]) => u)).toEqual(["a", "b", "c"]);

    await expect(preloader.load("bad")).rejects.toThrow("404");
    expect(preloader.has("bad")).toBe(false);
    await expect(preloader.load("bad")).rejects.toThrow("404");
    expect(load).toHaveBeenCalledTimes(5);
  });
});

it("formats an archived frame's day and time in the resort's zone", () => {
  expect(formatFrameDateTime(Date.parse("2026-11-30T19:00:00Z"), "America/Denver")).toBe(
    "Mon 12:00 PM",
  );
});
