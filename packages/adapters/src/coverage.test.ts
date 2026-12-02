import { matchCoverage, matchStatus, type FeedKind } from "@firstchair/geo";
import { describe, expect, it } from "vitest";

import { latestFixture, readFeatureFixture, runFixture } from "./fixtures.ts";
import { OVERRIDE_SLUGS, overridesFor } from "./overrides.ts";
import { ADAPTERS, getAdapter } from "./registry.ts";

const COLORADO = ["copper-mountain", "winter-park", "steamboat", "arapahoe-basin", "eldora"];

/** Feed lifts with no OpenStreetMap feature by any name in the fixture build. */
const KNOWN_LIFT_GAPS: Record<string, string[]> = {
  // Two learning lifts; OpenStreetMap has one unnamed carpet at Greenhorn Ranch that may be either.
  steamboat: ["Bonanza", "Easy Rider"],
};

async function matchFixtures(slug: string) {
  const adapter = getAdapter(slug)!;
  const features = readFeatureFixture(slug);
  if (!features) throw new Error(`${slug} has no openskidata.json fixture`);
  const result = await runFixture(adapter, latestFixture(slug)!);
  return { result, features, matches: matchStatus(result, features, overridesFor(slug)) };
}

describe("feature fixtures", () => {
  it("exist for every registered adapter", () => {
    for (const adapter of ADAPTERS)
      expect(readFeatureFixture(adapter.slug), adapter.slug).toBeDefined();
  });
});

describe.each(COLORADO)("%s name matching", (slug) => {
  it("matches every lift but the known gaps, and 85% of trails", async () => {
    const { matches } = await matchFixtures(slug);
    const missing = matches.lifts.filter((m) => !m.featureId).map((m) => m.name);
    expect(missing.sort()).toEqual([...(KNOWN_LIFT_GAPS[slug] ?? [])].sort());
    expect(matchCoverage(matches.trails).ratio).toBeGreaterThanOrEqual(0.85);
  });
});

describe("copper-mountain", () => {
  it("matches every lift", async () => {
    const { matches } = await matchFixtures("copper-mountain");
    expect(matches.lifts).toHaveLength(23);
    expect(matches.lifts.every((m) => m.featureId !== null)).toBe(true);
  });
});

describe.each(OVERRIDE_SLUGS)("%s overrides", (slug) => {
  it("name feed items and features that are in the fixtures", async () => {
    const { result, features } = await matchFixtures(slug);
    const overrides = overridesFor(slug);
    for (const kind of ["lifts", "trails"] as const satisfies FeedKind[]) {
      const items = new Map(result[kind].map((i) => [i.sourceId, i.name]));
      const ids = new Set(features[kind].map((f) => f.id));
      for (const [sourceId, override] of Object.entries(overrides[kind])) {
        expect(items.get(sourceId), `${kind} ${sourceId}`).toBe(override.name);
        for (const id of override.featureIds)
          expect(ids.has(id), `${override.name} ${id}`).toBe(true);
      }
    }
  });
});
