import { describe, expect, it } from "vitest";

import { buildResortGraph } from "./graph.ts";
import { planDay } from "./plan.ts";
import { NO_PREFS, powderDay, syntheticCopper } from "./testing/index.ts";
import type { PlannerStatus } from "./types.ts";

describe("a Copper-sized resort", () => {
  const copper = syntheticCopper();
  const status: PlannerStatus = {
    lifts: Object.fromEntries(copper.lifts.map((l) => [l.id, "open" as const])),
    runs: {},
  };
  const input = (hours: number) => ({
    resort: copper.resort,
    runs: copper.runs,
    lifts: copper.lifts,
    status,
    weather: powderDay().weather,
    rider: {
      ability: "expert" as const,
      prefs: { ...NO_PREFS, avoidCrowds: true },
      startTime: "2027-01-15T15:00:00Z",
      hours,
    },
  });

  it("serves every run and plans a full day in under 200 ms once the graph is cached", () => {
    const graph = buildResortGraph(copper.resort, copper.runs, copper.lifts);
    expect([...graph.servingLift.values()].filter((l) => l === null)).toEqual([]);
    planDay({ ...input(1), graph });

    const started = Date.now();
    const plan = planDay({ ...input(8), graph });
    const ms = Date.now() - started;

    expect(plan.zones.length).toBeGreaterThan(10);
    expect(plan.itinerary.length).toBeGreaterThan(20);
    expect(
      new Set(plan.itinerary.filter((s) => s.kind === "lift").map((s) => s.featureId)).size,
    ).toBeGreaterThan(1);
    expect(ms).toBeLessThan(200);
  });
});
