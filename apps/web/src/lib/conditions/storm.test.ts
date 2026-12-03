import { describe, expect, it } from "vitest";

import { findNextStorm } from "./storm";

const HOUR_MS = 60 * 60 * 1000;
const NOW = Date.parse("2026-12-03T18:00:00Z");

/** Hourly snowfall starting with the hour ending one hour after NOW. */
const hours = (cm: readonly number[]) =>
  cm.map((snowfallCm, i) => ({
    ts: new Date(NOW + (i + 1) * HOUR_MS).toISOString(),
    snowfallCm,
  }));
const at = (h: number) => new Date(NOW + h * HOUR_MS).toISOString();

describe("findNextStorm", () => {
  it("is unknown with no forecast hours", () => {
    expect(findNextStorm([], NOW, "summit")).toEqual({ kind: "unknown" });
    expect(findNextStorm(hours([1, 1]), NOW + 10 * HOUR_MS, "summit")).toEqual({
      kind: "unknown",
    });
  });

  it("calls three days dry when no 12 hours top 5 cm, and says how much flurries add up to", () => {
    const flurries = Array.from({ length: 72 }, (_, i) => (i % 6 === 0 ? 0.4 : 0));
    expect(findNextStorm(hours(flurries), NOW, "summit")).toEqual({
      kind: "dry",
      through: at(72),
      total: 4.8,
      point: "summit",
      source: "open-meteo",
      estimate: true,
    });
  });

  it("needs more than 5 cm: exactly 5 in 12 hours is still dry", () => {
    const five = [...Array(10).fill(0), ...Array(10).fill(0.5), ...Array(52).fill(0)];
    expect(findNextStorm(hours(five), NOW, "summit").kind).toBe("dry");
  });

  it("finds the first qualifying window and widens it to the whole run of snowy hours", () => {
    // Light snow from hour 20, heavy from hour 26 to 34, tapering until hour 40.
    const cm = Array.from({ length: 72 }, (_, i) =>
      i < 20 ? 0 : i < 26 ? 0.2 : i < 34 ? 1 : i < 40 ? 0.3 : 0,
    );
    expect(findNextStorm(hours(cm), NOW, "summit")).toEqual({
      kind: "storm",
      startsAt: at(20),
      endsAt: at(40),
      total: 11,
      peak12h: 9.2,
      point: "summit",
      source: "open-meteo",
      estimate: true,
    });
  });

  it("ignores hours before `from` and past 72 hours", () => {
    const cm = Array.from({ length: 100 }, (_, i) => (i < 6 || i >= 80 ? 2 : 0));
    expect(findNextStorm(hours(cm), NOW + 8 * HOUR_MS, "summit").kind).toBe("dry");
  });

  it("runs a storm still going at the end of the forecast to the last hour", () => {
    const cm = [...Array(66).fill(0), ...Array(6).fill(1.5)];
    expect(findNextStorm(hours(cm), NOW, "summit")).toMatchObject({
      kind: "storm",
      startsAt: at(66),
      endsAt: at(72),
      total: 9,
    });
  });
});
