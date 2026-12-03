import { describe, expect, it } from "vitest";

import {
  dayLabels,
  formatMoment,
  hourTicks,
  rangePercent,
  timeAtFraction,
  valueNear,
} from "./ticks";

const HOUR = 60 * 60 * 1000;
const DENVER = "America/Denver";
const range = {
  from: Date.parse("2026-11-26T01:00:00Z"),
  now: Date.parse("2026-12-03T01:00:00Z"),
  to: Date.parse("2026-12-06T00:00:00Z"),
};

describe("timeline ticks", () => {
  it("puts a tick on every hour of the 240-hour window with its local hour", () => {
    const ticks = hourTicks(range, DENVER);
    expect(ticks).toHaveLength(240);
    expect(ticks[0]).toEqual({ ms: range.from, localHour: 18 });
    expect(ticks.at(-1)).toEqual({ ms: range.to, localHour: 17 });
  });

  it("labels each local midnight and a partial first day long enough to fit", () => {
    const labels = dayLabels(hourTicks(range, DENVER), DENVER);
    expect(labels.map((l) => l.label)).toEqual([
      "Thu 26",
      "Fri 27",
      "Sat 28",
      "Sun 29",
      "Mon 30",
      "Tue 1",
      "Wed 2",
      "Thu 3",
      "Fri 4",
      "Sat 5",
    ]);
    expect(labels[1]).toEqual({
      ms: Date.parse("2026-11-27T07:00:00Z"),
      boundary: true,
      label: "Fri 27",
    });
    expect(labels.every((l) => l.boundary)).toBe(true);
  });

  it("labels a partial first day only when enough of it is in range", () => {
    const early = { ...range, from: Date.parse("2026-11-25T20:00:00Z") };
    const labels = dayLabels(hourTicks(early, DENVER), DENVER);
    expect(labels[0]).toEqual({ ms: early.from, boundary: false, label: "Wed 25" });
    expect(labels[1]?.label).toBe("Thu 26");
    // The real window starts at 6 PM local: six hours of Wednesday is too little to label.
    expect(dayLabels(hourTicks(range, DENVER), DENVER)[0]?.label).toBe("Thu 26");
  });

  it("formats moments in the resort's time zone", () => {
    expect(formatMoment(Date.parse("2026-11-28T22:00:00Z"), DENVER)).toBe(
      "Sat, Nov 28, 3:00 PM MST",
    );
  });

  it("maps track fractions to whole hours inside the range", () => {
    expect(rangePercent(range, range.from)).toBe(0);
    expect(rangePercent(range, range.to)).toBe(100);
    expect(timeAtFraction(range, 0.5)).toBe(range.from + 120 * HOUR);
    expect(timeAtFraction(range, 0.5 + 0.2 / 239)).toBe(range.from + 120 * HOUR);
    expect(timeAtFraction(range, -1)).toBe(range.from);
    expect(timeAtFraction(range, 2)).toBe(range.to);
  });

  it("reads the value at the nearest hour, and nothing more than an hour away", () => {
    const hours = [
      { ts: "2026-11-28T10:00:00Z", v: 1 },
      { ts: "2026-11-28T11:00:00Z", v: 2 },
      { ts: "2026-11-28T12:00:00Z", v: null },
    ];
    const at = (iso: string) => valueNear(hours, Date.parse(iso), (h) => h.v);
    expect(at("2026-11-28T10:20:00Z")).toBe(1);
    expect(at("2026-11-28T10:40:00Z")).toBe(2);
    expect(at("2026-11-28T12:10:00Z")).toBeNull();
    expect(at("2026-11-28T08:30:00Z")).toBeNull();
  });
});
