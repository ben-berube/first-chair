import { describe, expect, it } from "vitest";

import {
  civilDaylight,
  daylightWindows,
  isCivilDaylight,
  longestDaylightGap,
} from "./daylight";

/** Union Peak, Copper Mountain. */
const LAT = 39.46833;
const LNG = -106.17495;
const MINUTE = 60_000;

const near = (actual: Date, expectedIso: string, minutes: number) =>
  expect(Math.abs(actual.getTime() - Date.parse(expectedIso)) / MINUTE).toBeLessThan(minutes);

describe("civil daylight", () => {
  it("finds Copper's civil dawn and dusk in December and June", () => {
    // Almanac times for Summit County are about 06:40 and 17:06 MST in early December and 05:00 and 21:03 MDT at the
    // June solstice; the low-precision sun model lands within a few minutes.
    const dec = civilDaylight(new Date("2026-12-07T19:00:00Z"), LAT, LNG)!;
    near(dec.dawn, "2026-12-07T13:40:00Z", 10);
    near(dec.dusk, "2026-12-08T00:06:00Z", 10);
    const jun = civilDaylight(new Date("2026-06-21T18:00:00Z"), LAT, LNG)!;
    near(jun.dawn, "2026-06-21T11:00:00Z", 10);
    near(jun.dusk, "2026-06-22T03:03:00Z", 10);
  });

  it("picks the solar day nearest the moment, even near local midnight", () => {
    const lateEvening = civilDaylight(new Date("2026-12-08T05:30:00Z"), LAT, LNG)!;
    near(lateEvening.dawn, "2026-12-07T13:41:00Z", 6);
    const earlyMorning = civilDaylight(new Date("2026-12-08T08:00:00Z"), LAT, LNG)!;
    near(earlyMorning.dawn, "2026-12-08T13:42:00Z", 6);
  });

  it("is daylight at noon and not at night", () => {
    expect(isCivilDaylight(new Date("2026-12-07T19:00:00Z"), LAT, LNG)).toBe(true);
    expect(isCivilDaylight(new Date("2026-12-08T06:00:00Z"), LAT, LNG)).toBe(false);
    expect(isCivilDaylight(new Date("2026-12-07T13:30:00Z"), LAT, LNG)).toBe(false);
    expect(isCivilDaylight(new Date("2026-12-07T13:55:00Z"), LAT, LNG)).toBe(true);
  });

  it("has no civil daylight window in the polar night", () => {
    expect(civilDaylight(new Date("2026-12-21T12:00:00Z"), 85, 0)).toBeNull();
  });

  it("lists each day's daylight clipped to a span", () => {
    const from = new Date("2026-12-05T18:00:00Z");
    const to = new Date("2026-12-07T18:00:00Z");
    const windows = daylightWindows(from, to, LAT, LNG);
    expect(windows).toHaveLength(3);
    expect(windows[0]!.dawn).toEqual(from);
    expect(windows[2]!.dusk).toEqual(to);
  });
});

describe("longestDaylightGap", () => {
  const day = civilDaylight(new Date("2026-12-07T19:00:00Z"), LAT, LNG)!;
  const every = (minutes: number, skip?: [number, number]) => {
    const times: number[] = [];
    for (let t = day.dawn.getTime(); t <= day.dusk.getTime(); t += minutes * MINUTE) {
      if (skip && t > skip[0] && t < skip[1]) continue;
      times.push(t);
    }
    return times;
  };
  const span = [new Date("2026-12-07T07:00:00Z"), new Date("2026-12-08T07:00:00Z")] as const;

  it("ignores the night and measures the day", () => {
    expect(longestDaylightGap(every(10), ...span, LAT, LNG)!.ms).toBeLessThanOrEqual(10 * MINUTE);
  });

  it("finds a hole in the afternoon", () => {
    const noon = Date.parse("2026-12-07T19:00:00Z");
    const gap = longestDaylightGap(every(10, [noon, noon + 45 * MINUTE]), ...span, LAT, LNG)!;
    expect(gap.ms).toBeGreaterThan(40 * MINUTE);
    expect(gap.from.getTime()).toBeLessThanOrEqual(noon);
  });

  it("counts a late first frame from dawn", () => {
    const late = every(10).filter((t) => t > day.dawn.getTime() + 50 * MINUTE);
    const gap = longestDaylightGap(late, ...span, LAT, LNG)!;
    expect(gap.from).toEqual(day.dawn);
  });
});
