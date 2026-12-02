import { describe, expect, it } from "vitest";

import { toDifficulty, toLiftStatus, toTrailStatus } from "./normalize.ts";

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
