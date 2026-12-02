import { describe, expect, it } from "vitest";

import {
  normalizeName,
  numberToWords,
  toDifficulty,
  toLiftStatus,
  toTrailStatus,
} from "./normalize.ts";

describe("normalizeName", () => {
  it.each([
    ["American Eagle Express Lift", "american eagle"],
    ["american eagle", "american eagle"],
    ["  Super Bee  ", "super bee"],
    ["Lift 6", "six"],
    ["Excelerator Chair", "excelerator"],
    ["Timberline Express Quad", "timberline"],
    ["Rendezvous Chairlift", "rendezvous"],
    ["T2", "t two"],
    ["Chair 12", "twelve"],
    ["Storm King Poma", "storm king poma"],
    ["Sankt Johann — Gondel", "sankt johann gondel"],
    ["Pâquis", "paquis"],
    ["Sun & Moon", "sun and moon"],
    ["Express Lift", "express lift"],
  ])("%j -> %j", (input, expected) => {
    expect(normalizeName(input)).toBe(expected);
  });
});

describe("numberToWords", () => {
  it.each([
    [0, "zero"],
    [6, "six"],
    [13, "thirteen"],
    [40, "forty"],
    [42, "forty two"],
    [100, "one hundred"],
    [305, "three hundred five"],
    [2026, "two thousand twenty six"],
  ])("%i -> %j", (n, words) => {
    expect(numberToWords(n)).toBe(words);
  });
});

describe("status vocabulary", () => {
  it.each([
    ["Open", "open"],
    ["OPERATING", "open"],
    ["Closed", "closed"],
    ["Closed for season", "closed"],
    ["Not Running", "closed"],
    ["Wind Hold", "hold"],
    ["On Hold", "hold"],
    ["Delayed", "hold"],
    ["Expected 10:30am", "scheduled"],
    ["Opening soon", "scheduled"],
    ["Scheduled", "scheduled"],
    ["", "unknown"],
    [undefined, "unknown"],
  ] as const)("lift %j -> %s", (text, status) => {
    expect(toLiftStatus(text)).toBe(status);
  });

  it.each([
    ["Open", "open"],
    ["Groomed", "groomed"],
    ["Closed", "closed"],
    ["?", "unknown"],
  ] as const)("trail %j -> %s", (text, status) => {
    expect(toTrailStatus(text)).toBe(status);
  });

  it.each([
    ["Easiest", "green"],
    ["Beginner", "green"],
    ["More Difficult", "blue"],
    ["Intermediate", "blue"],
    ["Most Difficult", "black"],
    ["Black Diamond", "black"],
    ["Double Black Diamond", "double-black"],
    ["Expert", "double-black"],
    ["Terrain Park", "terrain-park"],
    ["", undefined],
  ] as const)("difficulty %j -> %s", (text, difficulty) => {
    expect(toDifficulty(text)).toBe(difficulty);
  });
});
