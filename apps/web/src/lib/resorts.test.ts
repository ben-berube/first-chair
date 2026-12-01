import { RESORTS, TIERS } from "@firstchair/resorts";
import { describe, expect, it } from "vitest";
import { filterResorts, groupByTier, regionLabel, resortHref, tierLabel } from "@/lib/resorts";

describe("filterResorts", () => {
  it("returns every registry resort, sorted by name, for an empty query", () => {
    const all = filterResorts("  ");
    expect(all).toHaveLength(RESORTS.length);
    const names = all.map((r) => r.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en")));
  });

  it("narrows to matching resorts as the user types", () => {
    const results = filterResorts("copper");
    expect(results[0]?.slug).toBe("copper-mountain");
    expect(results.length).toBeLessThan(RESORTS.length);
  });

  it("returns nothing for a query with no match", () => {
    expect(filterResorts("zzzz-not-a-resort")).toEqual([]);
  });
});

describe("groupByTier", () => {
  it("keeps every resort and orders groups by tier", () => {
    const groups = groupByTier(filterResorts(""));
    expect(groups.map((g) => g.tier)).toEqual([...TIERS]);
    expect(groups.reduce((n, g) => n + g.resorts.length, 0)).toBe(RESORTS.length);
    for (const g of groups) expect(g.resorts.every((r) => r.tier === g.tier)).toBe(true);
  });

  it("drops tiers with no resorts", () => {
    const groups = groupByTier(filterResorts("copper"));
    expect(groups.every((g) => g.resorts.length > 0)).toBe(true);
    expect(groups.map((g) => g.tier)).toContain("unlimited");
  });
});

describe("labels", () => {
  it("names every tier", () => {
    expect(TIERS.map(tierLabel)).toEqual(["Unlimited", "7-Day", "Bonus"]);
  });

  it("formats region with the country name", () => {
    expect(regionLabel({ region: "Colorado", country: "US" })).toBe("Colorado, United States");
  });

  it("links to the resort route", () => {
    expect(resortHref("copper-mountain")).toBe("/r/copper-mountain");
  });
});
