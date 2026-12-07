import { describe, expect, it } from "vitest";

import { buildResortGraph } from "./graph.ts";
import { planDay } from "./plan.ts";
import { NO_PREFS, powderDay, syntheticCopper } from "./testing/index.ts";
import type { PlannerStatus } from "./types.ts";

// CPU time rather than wall time, best of several so the JIT has settled: CI runs every package's tests at once on a
// few shared cores. The planner has no Node types so its source can't reach for Node globals, hence reading `process`
// through `globalThis`.
const { process } = globalThis as unknown as {
  process: { cpuUsage(): { user: number; system: number } };
};
const cpuMs = () => {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
};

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
    let plan = planDay({ ...input(8), graph });
    let ms = Infinity;
    for (let i = 0; i < 5; i += 1) {
      const started = cpuMs();
      plan = planDay({ ...input(8), graph });
      ms = Math.min(ms, cpuMs() - started);
    }

    expect(plan.zones.length).toBeGreaterThan(10);
    expect(plan.itinerary.length).toBeGreaterThan(20);
    expect(
      new Set(plan.itinerary.filter((s) => s.kind === "lift").map((s) => s.featureId)).size,
    ).toBeGreaterThan(1);
    expect(ms).toBeLessThan(200);
  });
});
