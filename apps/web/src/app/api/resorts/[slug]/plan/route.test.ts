import { listResorts } from "@firstchair/resorts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { copperGeoFixture, fixtureFetch } from "@/lib/plan/testing";
import { POST, type PlanRequest } from "./route";

const MANIFEST_URL = "https://geo.test/manifest.json";
const fixture = copperGeoFixture();

const post = (slug: string, body: PlanRequest | unknown) =>
  POST(
    new Request(`http://localhost/api/resorts/${slug}/plan`, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    }),
    { params: Promise.resolve({ slug }) },
  );

type PlanBody = {
  zones: { liftId: string; rank: number; runIds: string[] }[];
  itinerary: { kind: "lift" | "run"; featureId: string; reason: string }[];
  highlightFeatureIds: string[];
  notes: string[];
  computeMs: number;
};

beforeAll(() => {
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("NEXT_PUBLIC_GEO_MANIFEST_URL", MANIFEST_URL);
  vi.stubGlobal("fetch", fixtureFetch(fixture, MANIFEST_URL));
});

afterAll(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("POST /api/resorts/[slug]/plan", () => {
  it("404s an unknown resort", async () => {
    expect((await post("not-a-resort", { ability: "blue" })).status).toBe(404);
  });

  it("400s a request it can't read", async () => {
    expect((await post("copper-mountain", { ability: "pro" })).status).toBe(400);
    expect((await post("copper-mountain", { ability: "blue", hours: 30 })).status).toBe(400);
    expect((await post("copper-mountain", { ability: "blue", startTime: "tomorrow" })).status).toBe(
      400,
    );
    const farOut = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
    expect((await post("copper-mountain", { ability: "blue", startTime: farOut })).status).toBe(
      400,
    );
  });

  it("503s a resort with no trail map yet", async () => {
    const other = listResorts().find((r) => r.slug !== "copper-mountain")!;
    const res = await post(other.slug, { ability: "blue" });
    expect(res.status).toBe(503);
  });

  it("plans Copper with every run and lift loaded and reports how long it took", async () => {
    // The first request converts the geometry and builds the graph; later ones reuse it.
    await post("copper-mountain", { ability: "black" });
    const res = await post("copper-mountain", {
      ability: "expert",
      prefs: { trees: true, avoidCrowds: true },
      startTime: new Date().toISOString(),
      hours: 8,
    });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("server-timing")).toMatch(/^plan;dur=[\d.]+, total;dur=[\d.]+$/);
    const body = (await res.json()) as PlanBody;
    // Wall time on shared CI cores is mostly other processes; packages/planner's perf test holds the 200 ms budget.
    expect(body.computeMs).toBeGreaterThan(0);
    expect(body.zones.length).toBeGreaterThan(10);
    expect(body.zones[0]!.rank).toBe(1);
    expect(body.itinerary[0]!.kind).toBe("lift");
    expect(body.itinerary.every((s) => s.reason.length > 0)).toBe(true);
    const ids = new Set([...fixture.copper.runs, ...fixture.copper.lifts].map((f) => f.id));
    expect(body.highlightFeatureIds.length).toBeGreaterThan(0);
    for (const id of body.highlightFeatureIds) expect(ids.has(id)).toBe(true);
    // No database here, so no live status or weather.
    expect(body.notes.join(" ")).toMatch(/No weather data/);
    expect(body.notes.join(" ")).toMatch(/No live lift status/);
  });

  it("defaults the preferences, start time, and length", async () => {
    const before = Date.now();
    const res = await post("copper-mountain", { ability: "green" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { startTime: string; endTime: string };
    const start = Date.parse(body.startTime);
    expect(start).toBeGreaterThanOrEqual(before - 1000);
    expect(Date.parse(body.endTime) - start).toBe(4 * 60 * 60 * 1000);
  });
});
