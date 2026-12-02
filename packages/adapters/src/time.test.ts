import { describe, expect, it } from "vitest";

import { localTimeToIso, localWeekday } from "./time.ts";

describe("localTimeToIso", () => {
  it.each([
    ["2026-12-01 05:00:00", "America/Denver", "2026-12-01T12:00:00.000Z"],
    ["2026-12-01T05:13", "America/Denver", "2026-12-01T12:13:00.000Z"],
    ["2026-07-04 09:30:00", "America/Denver", "2026-07-04T15:30:00.000Z"],
    ["2026-03-08 03:30:00", "America/Denver", "2026-03-08T09:30:00.000Z"],
    ["2026-12-01 05:00:00", "Asia/Tokyo", "2026-11-30T20:00:00.000Z"],
  ])("%s in %s -> %s", (wall, timezone, expected) => {
    expect(localTimeToIso(wall, timezone)).toBe(expected);
  });

  it("refuses timestamps it does not recognize", () => {
    expect(() => localTimeToIso("Dec 1, 2026 5am", "America/Denver")).toThrow(
      'unrecognized local time "Dec 1, 2026 5am"',
    );
  });
});

describe("localWeekday", () => {
  it("reads the weekday on the resort's wall clock, not in UTC", () => {
    const at = new Date("2026-12-02T03:00:00Z");
    expect(localWeekday("UTC", at)).toBe("Wednesday");
    expect(localWeekday("America/Denver", at)).toBe("Tuesday");
  });
});
