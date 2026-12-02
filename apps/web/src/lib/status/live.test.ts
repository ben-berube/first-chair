import { describe, expect, it } from "vitest";

import { formatAge, freshness, groupLifts, indexByFeature, openTerrain } from "./live";
import type { ResortStatusResponse } from "./read";

const DENVER = "America/Denver";
// 10:00 in Denver.
const now = new Date("2026-12-01T17:00:00.000Z");
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000).toISOString();

const lift = (over: Partial<ResortStatusResponse["lifts"][number]>) => ({
  resortSlug: "copper-mountain",
  sourceId: over.name ?? "lift",
  name: "Lift",
  status: "open" as const,
  observedAt: minutesAgo(4),
  ...over,
});

const trail = (over: Partial<ResortStatusResponse["trails"][number]>) => ({
  resortSlug: "copper-mountain",
  sourceId: over.name ?? "trail",
  name: "Trail",
  status: "open" as const,
  observedAt: minutesAgo(4),
  ...over,
});

function response(over: Partial<ResortStatusResponse> = {}): ResortStatusResponse {
  return {
    resortSlug: "copper-mountain",
    coverage: "live",
    lifts: [
      lift({ name: "American Eagle", featureId: "way/1", featureIds: ["way/1"] }),
      lift({ name: "Super Bee", status: "hold", featureId: "way/2", featureIds: ["way/2"] }),
      lift({ name: "Storm King", status: "closed", featureIds: [] }),
    ],
    trails: [
      trail({
        name: "Bouncer",
        status: "groomed",
        featureId: "way/10",
        featureIds: ["way/10", "way/11"],
      }),
      trail({ name: "Main Vein", groomed: true, featureId: "way/12", featureIds: ["way/12"] }),
      trail({ name: "Enchanted Forest", status: "closed", featureId: "way/13" }),
    ],
    snow: {
      resortSlug: "copper-mountain",
      new24h: 7.6,
      baseDepth: 81,
      openLifts: 9,
      totalLifts: 24,
      openAcres: 1240,
      observedAt: minutesAgo(60),
    },
    observedAt: minutesAgo(4),
    fetchedAt: minutesAgo(2),
    stale: false,
    ...over,
  };
}

describe("indexByFeature", () => {
  it("keys every matched segment by feature id and leaves unmatched items out", () => {
    const index = indexByFeature(response());
    expect(index.slug).toBe("copper-mountain");
    expect(Object.fromEntries(index.byFeature)).toEqual({
      "way/1": { kind: "lift", status: "open" },
      "way/2": { kind: "lift", status: "hold" },
      "way/10": { kind: "run", status: "groomed", groomed: true },
      "way/11": { kind: "run", status: "groomed", groomed: true },
      "way/12": { kind: "run", status: "open", groomed: true },
      "way/13": { kind: "run", status: "closed", groomed: false },
    });
  });
});

describe("openTerrain", () => {
  it("counts open lifts and trails from the lists, groomed trails as open", () => {
    expect(openTerrain(response())).toEqual({
      lifts: { open: 1, total: 3 },
      trails: { open: 2, total: 3 },
      openAcres: 1240,
      new24hCm: 7.6,
      baseDepthCm: 81,
    });
  });

  it("falls back to the snow report's totals, and never invents a zero", () => {
    const terrain = openTerrain(response({ lifts: [], trails: [], snow: null }));
    expect(terrain).toEqual({
      lifts: null,
      trails: null,
      openAcres: null,
      new24hCm: null,
      baseDepthCm: null,
    });
    expect(openTerrain(response({ lifts: [] })).lifts).toEqual({ open: 9, total: 24 });
  });
});

describe("freshness", () => {
  it("is fresh with the age of the newest observation", () => {
    expect(freshness(response(), DENVER, now)).toEqual({ kind: "fresh", ageMinutes: 4 });
  });

  it("goes stale past 30 minutes during resort-local operating hours", () => {
    const thirty = response({ observedAt: minutesAgo(30) });
    expect(freshness(thirty, DENVER, now).kind).toBe("fresh");
    const old = response({ observedAt: minutesAgo(31) });
    expect(freshness(old, DENVER, now)).toEqual({ kind: "stale", ageMinutes: 31 });
  });

  it("is never stale outside operating hours", () => {
    // 01:00 in Denver, nine hours after the last report.
    const night = new Date("2026-12-02T08:00:00.000Z");
    const status = response({ observedAt: "2026-12-01T23:00:00.000Z" });
    expect(freshness(status, DENVER, night)).toEqual({ kind: "fresh", ageMinutes: 540 });
    expect(freshness(response({ observedAt: null }), DENVER, night)).toEqual({ kind: "waiting" });
  });

  it("is stale with no observation during operating hours, and when the server says so", () => {
    expect(freshness(response({ observedAt: null }), DENVER, now)).toEqual({
      kind: "stale",
      ageMinutes: null,
    });
    expect(freshness(response({ stale: true }), DENVER, now).kind).toBe("stale");
  });

  it("reports no feed for resorts without an adapter", () => {
    const none = response({
      coverage: "none",
      lifts: [],
      trails: [],
      snow: null,
      observedAt: null,
    });
    expect(freshness(none, DENVER, now)).toEqual({ kind: "none" });
  });
});

describe("formatAge", () => {
  it("reads in minutes, then hours, then days", () => {
    expect(formatAge(0)).toBe("just now");
    expect(formatAge(4)).toBe("4 min ago");
    expect(formatAge(125)).toBe("2 h ago");
    expect(formatAge(3 * 24 * 60)).toBe("3 d ago");
  });
});

describe("groupLifts", () => {
  it("groups in panel order, by name, without empty groups", () => {
    const groups = groupLifts([
      lift({ name: "Timberline", status: "closed" }),
      lift({ name: "Super Bee", status: "hold" }),
      lift({ name: "Excelerator", status: "open" }),
      lift({ name: "American Eagle", status: "open" }),
    ]);
    expect(groups.map((g) => [g.status, g.lifts.map((l) => l.name)])).toEqual([
      ["open", ["American Eagle", "Excelerator"]],
      ["hold", ["Super Bee"]],
      ["closed", ["Timberline"]],
    ]);
  });
});
