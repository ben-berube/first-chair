import { defineAdapter, nullAdapter, type ResortAdapter } from "@firstchair/adapters";
import type { StatusSnapshots } from "@firstchair/db";
import { getResort } from "@firstchair/resorts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getResortStatus, type ResortStatusResponse } from "@/lib/status/read";
import { GET } from "./route";

const db = vi.hoisted(() => ({
  configured: true,
  latestStatusSnapshots: vi.fn(),
}));

const wired = vi.hoisted(() => new Set<string>());

vi.mock("@firstchair/adapters", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@firstchair/adapters")>();
  return {
    ...actual,
    getAdapter: (slug: string) =>
      wired.has(slug)
        ? actual.defineAdapter({ slug, fetchStatus: () => ({ lifts: [], trails: [] }) })
        : actual.nullAdapter(slug),
  };
});

vi.mock("@firstchair/db", () => ({
  isDatabaseConfigured: () => db.configured,
  getDb: () => ({}),
  latestStatusSnapshots: db.latestStatusSnapshots,
}));

const copper = getResort("copper-mountain")!;
const live: ResortAdapter = defineAdapter({
  slug: "copper-mountain",
  fetchStatus: () => ({ lifts: [], trails: [] }),
});
// 10:00 in Denver.
const now = new Date("2026-12-01T17:00:00.000Z");
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);

function snapshots(observedMinutesAgo: number): StatusSnapshots {
  const observedAt = minutesAgo(observedMinutesAgo);
  const fetchedAt = minutesAgo(2);
  const base = { id: 1, resortSlug: "copper-mountain", observedAt, fetchedAt, stale: false };
  const unmatched = { featureId: null, featureIds: null };
  return {
    lifts: [
      {
        ...base,
        featureId: "way/48031627",
        featureIds: ["way/48031627"],
        sourceId: "eagle",
        name: "American Eagle",
        status: "open",
        raw: "open",
        zone: "Center",
        waitMinutes: 4,
        hours: null,
      },
      {
        ...base,
        ...unmatched,
        id: 2,
        sourceId: "super-bee",
        name: "Super Bee",
        status: "hold",
        raw: "Wind Hold",
        zone: null,
        waitMinutes: null,
        hours: "9-4",
      },
    ],
    trails: [
      {
        ...base,
        ...unmatched,
        sourceId: "bouncer",
        name: "Bouncer",
        status: "groomed",
        raw: null,
        zone: "East",
        difficulty: "green",
        groomed: true,
      },
    ],
    snow: {
      ...base,
      new24hCm: 7.5,
      new48hCm: null,
      new7dCm: null,
      baseDepthCm: 80,
      seasonTotalCm: null,
      surface: "Packed Powder",
      openTrails: 1,
      totalTrails: 1,
      openLifts: 1,
      totalLifts: 2,
      openAcres: null,
      observedAt: minutesAgo(observedMinutesAgo + 60),
    },
  };
}

describe("getResortStatus", () => {
  beforeEach(() => {
    db.latestStatusSnapshots.mockReset();
  });

  it("returns the latest batch in the adapter contract shape, with feature ids, observedAt, and fetchedAt", async () => {
    db.latestStatusSnapshots.mockResolvedValue(snapshots(5));
    const status = await getResortStatus({ resort: copper, adapter: live, db: {} as never, now });

    expect(status).toEqual({
      resortSlug: "copper-mountain",
      coverage: "live",
      lifts: [
        {
          resortSlug: "copper-mountain",
          sourceId: "eagle",
          name: "American Eagle",
          status: "open",
          raw: "open",
          zone: "Center",
          waitMinutes: 4,
          featureId: "way/48031627",
          featureIds: ["way/48031627"],
          observedAt: minutesAgo(5).toISOString(),
        },
        {
          resortSlug: "copper-mountain",
          sourceId: "super-bee",
          name: "Super Bee",
          status: "hold",
          raw: "Wind Hold",
          hours: "9-4",
          observedAt: minutesAgo(5).toISOString(),
        },
      ],
      trails: [
        {
          resortSlug: "copper-mountain",
          sourceId: "bouncer",
          name: "Bouncer",
          status: "groomed",
          zone: "East",
          difficulty: "green",
          groomed: true,
          observedAt: minutesAgo(5).toISOString(),
        },
      ],
      snow: {
        resortSlug: "copper-mountain",
        new24h: 7.5,
        baseDepth: 80,
        surface: "Packed Powder",
        openTrails: 1,
        totalTrails: 1,
        openLifts: 1,
        totalLifts: 2,
        observedAt: minutesAgo(65).toISOString(),
      },
      observedAt: minutesAgo(5).toISOString(),
      fetchedAt: minutesAgo(2).toISOString(),
      stale: false,
    } satisfies ResortStatusResponse);
  });

  it("is stale when the newest observation is over 30 minutes old during operating hours", async () => {
    db.latestStatusSnapshots.mockResolvedValue(snapshots(31));
    expect(
      (await getResortStatus({ resort: copper, adapter: live, db: {} as never, now })).stale,
    ).toBe(true);
    const night = new Date("2026-12-02T08:00:00.000Z");
    expect(
      (await getResortStatus({ resort: copper, adapter: live, db: {} as never, now: night })).stale,
    ).toBe(false);
  });

  it("is stale with no data at all during operating hours", async () => {
    db.latestStatusSnapshots.mockResolvedValue({ lifts: [], trails: [], snow: null });
    expect(
      await getResortStatus({ resort: copper, adapter: live, db: {} as never, now }),
    ).toMatchObject({
      lifts: [],
      observedAt: null,
      fetchedAt: null,
      stale: true,
    });
  });

  it("answers for resorts with no adapter with coverage none and no query", async () => {
    const status = await getResortStatus({
      resort: copper,
      adapter: nullAdapter("copper-mountain"),
      db: {} as never,
      now,
    });
    expect(status).toEqual({
      resortSlug: "copper-mountain",
      coverage: "none",
      lifts: [],
      trails: [],
      snow: null,
      observedAt: null,
      fetchedAt: null,
      stale: false,
    });
    expect(db.latestStatusSnapshots).not.toHaveBeenCalled();
  });
});

describe("GET /api/resorts/[slug]/status", () => {
  const call = (slug: string) =>
    GET(new Request(`http://localhost/api/resorts/${slug}/status`), {
      params: Promise.resolve({ slug }),
    });

  beforeEach(() => {
    db.configured = true;
    db.latestStatusSnapshots.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns 404 for an unknown resort", async () => {
    const res = await call("not-a-resort");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "unknown resort: not-a-resort" });
  });

  it("returns the uniform shape, cached at the edge for 60 seconds", async () => {
    const res = await call("copper-mountain");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=0, s-maxage=60");
    const body = (await res.json()) as ResortStatusResponse;
    expect(Object.keys(body).sort()).toEqual(
      [
        "coverage",
        "fetchedAt",
        "lifts",
        "observedAt",
        "resortSlug",
        "snow",
        "stale",
        "trails",
      ].sort(),
    );
    expect(body.resortSlug).toBe("copper-mountain");
  });

  it("works without a database", async () => {
    db.configured = false;
    const res = await call("eldora");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      resortSlug: "eldora",
      lifts: [],
      trails: [],
      snow: null,
    });
  });

  describe("for a resort with an adapter", () => {
    beforeEach(() => {
      wired.add("copper-mountain");
    });

    afterEach(() => {
      wired.clear();
    });

    it("reads the latest snapshots", async () => {
      db.latestStatusSnapshots.mockResolvedValue(snapshots(5));
      const res = await call("copper-mountain");
      expect(res.status).toBe(200);
      const body = (await res.json()) as ResortStatusResponse;
      expect(body.coverage).toBe("live");
      expect(body.lifts.map((l) => l.name)).toEqual(["American Eagle", "Super Bee"]);
      expect(db.latestStatusSnapshots).toHaveBeenCalledWith({}, "copper-mountain");
    });

    it("returns 503, uncached, when the database read fails", async () => {
      db.latestStatusSnapshots.mockRejectedValue(new Error("connection reset"));
      const res = await call("copper-mountain");
      expect(res.status).toBe(503);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.json()).toEqual({ error: "status unavailable" });
    });
  });
});
