import { describe, expect, it } from "vitest";

import { isDue, isOperatingHours, isStale, localHour, pollIntervalMinutes } from "./schedule.ts";

const DENVER = "America/Denver";
const at = (iso: string) => new Date(iso);
const minutesBefore = (date: Date, minutes: number) => new Date(date.getTime() - minutes * 60_000);

describe("operating hours", () => {
  it("reads the resort's wall clock, through daylight saving", () => {
    expect(localHour(DENVER, at("2026-12-01T13:00:00Z"))).toBe(6); // MST, UTC-7
    expect(localHour(DENVER, at("2026-07-01T12:00:00Z"))).toBe(6); // MDT, UTC-6
    expect(localHour("Asia/Tokyo", at("2026-12-01T15:00:00Z"))).toBe(0);
  });

  it.each([
    ["2026-12-01T12:59:00Z", false], // 05:59 Denver
    ["2026-12-01T13:00:00Z", true], // 06:00
    ["2026-12-02T00:59:00Z", true], // 17:59
    ["2026-12-02T01:00:00Z", false], // 18:00
  ])("%s is operating hours in Denver: %s", (iso, expected) => {
    expect(isOperatingHours(DENVER, at(iso))).toBe(expected);
  });

  it("polls every 10 minutes during operating hours and hourly otherwise", () => {
    expect(pollIntervalMinutes(DENVER, at("2026-12-01T17:00:00Z"))).toBe(10);
    expect(pollIntervalMinutes(DENVER, at("2026-12-01T08:00:00Z"))).toBe(60);
    expect(pollIntervalMinutes("Europe/Zurich", at("2026-12-01T08:00:00Z"))).toBe(10);
  });
});

describe("isDue", () => {
  const day = at("2026-12-01T17:00:00Z"); // 10:00 Denver
  const night = at("2026-12-02T08:00:00Z"); // 01:00 Denver

  it("is due with no previous attempt", () => {
    expect(isDue({ timezone: DENVER, now: day, lastRunAt: null })).toBe(true);
  });

  it("waits 10 minutes by day, with a little slack for early ticks", () => {
    expect(isDue({ timezone: DENVER, now: day, lastRunAt: minutesBefore(day, 7) })).toBe(false);
    expect(isDue({ timezone: DENVER, now: day, lastRunAt: minutesBefore(day, 9) })).toBe(true);
    expect(isDue({ timezone: DENVER, now: day, lastRunAt: minutesBefore(day, 15) })).toBe(true);
  });

  it("waits an hour overnight, so 15-minute ticks only run it once an hour", () => {
    expect(isDue({ timezone: DENVER, now: night, lastRunAt: minutesBefore(night, 15) })).toBe(
      false,
    );
    expect(isDue({ timezone: DENVER, now: night, lastRunAt: minutesBefore(night, 45) })).toBe(
      false,
    );
    expect(isDue({ timezone: DENVER, now: night, lastRunAt: minutesBefore(night, 59) })).toBe(true);
  });
});

describe("isStale", () => {
  const day = at("2026-12-01T17:00:00Z");
  const night = at("2026-12-02T08:00:00Z");

  it("is stale past 30 minutes during operating hours", () => {
    expect(isStale({ timezone: DENVER, now: day, observedAt: minutesBefore(day, 30) })).toBe(false);
    expect(isStale({ timezone: DENVER, now: day, observedAt: minutesBefore(day, 31) })).toBe(true);
  });

  it("counts having no observation as stale during operating hours", () => {
    expect(isStale({ timezone: DENVER, now: day, observedAt: null })).toBe(true);
  });

  it("is never stale outside operating hours", () => {
    expect(isStale({ timezone: DENVER, now: night, observedAt: minutesBefore(night, 600) })).toBe(
      false,
    );
    expect(isStale({ timezone: DENVER, now: night, observedAt: null })).toBe(false);
  });
});
