import { describe, expect, it } from "vitest";

import { ABILITY_LEVEL } from "./features.ts";
import { buildResortGraph } from "./graph.ts";
import { planDay, type ItineraryStep, type Plan } from "./plan.ts";
import {
  FIXTURE_LIFTS,
  FIXTURE_RESORT,
  FIXTURE_RUNS,
  LIFT,
  NO_PREFS,
  RUN,
  SCENARIOS,
  bluebirdSpring,
  earlySeason,
  powderDay,
  windyDay,
  type Scenario,
} from "./testing/index.ts";
import type { Ability, RiderPrefs } from "./types.ts";

const graph = buildResortGraph(FIXTURE_RESORT, FIXTURE_RUNS, FIXTURE_LIFTS);
const plan = (s: Scenario) => planDay({ ...s, graph });

const rank = (p: Plan, runId: string) => {
  const i = p.runs.findIndex((r) => r.runId === runId);
  if (i < 0) throw new Error(`${runId} not in plan`);
  return i;
};
const runSteps = (p: Plan) =>
  p.itinerary.filter((s): s is Extract<ItineraryStep, { kind: "run" }> => s.kind === "run");
const liftSteps = (p: Plan) => p.itinerary.filter((s) => s.kind === "lift");
const firstIndex = (p: Plan, runId: string) => runSteps(p).findIndex((s) => s.featureId === runId);

describe("powder day with the upper lift closed", () => {
  const p = plan(powderDay());

  it("ranks north-facing glades under an open lift above the closed-lift bowl and the south-facing groomer", () => {
    for (const glade of [RUN.northGlades, RUN.timberTrees]) {
      expect(rank(p, glade)).toBeLessThan(rank(p, RUN.summitBowl));
      expect(rank(p, glade)).toBeLessThan(rank(p, RUN.sunshineGroomer));
    }
    expect(p.runs[0]!.runId).toBe(RUN.northGlades);
  });

  it("says why the bowl is out, even though its snow is deepest", () => {
    const bowl = p.runs.find((r) => r.runId === RUN.summitBowl)!;
    expect(bowl.gate).toBe("lift-closed");
    expect(bowl.points.freshSnow).toBeGreaterThan(p.runs[0]!.points.freshSnow!);
  });

  it("spends the morning in the north-facing glades off Base Express", () => {
    expect(p.itinerary[0]).toMatchObject({ kind: "lift", featureId: LIFT.baseExpress });
    expect(runSteps(p)[0]!.featureId).toBe(RUN.northGlades);
    expect(
      runSteps(p).every((s) => s.featureId === RUN.northGlades || s.featureId === RUN.timberTrees),
    ).toBe(true);
    expect(liftSteps(p).some((s) => s.featureId === LIFT.peakChair)).toBe(false);
    expect(runSteps(p)[0]!.reason).toMatch(/cm of new snow/);
    expect(runSteps(p)[0]!.reason).toMatch(/north-facing/);
  });

  it("ranks Base Express first among the zones", () => {
    expect(p.zones[0]!.liftId).toBe(LIFT.baseExpress);
    expect(p.zones.some((z) => z.liftId === LIFT.peakChair)).toBe(false);
    expect(p.highlightFeatureIds.slice(0, 2)).toEqual([LIFT.baseExpress, RUN.northGlades]);
  });

  it("puts groomers first for a blue rider who wants them", () => {
    const groomers = plan({
      ...powderDay(),
      rider: { ...powderDay().rider, ability: "blue", prefs: { ...NO_PREFS, groomers: true } },
    });
    expect(rank(groomers, RUN.mainStreet)).toBeLessThan(rank(groomers, RUN.timberTrees));
    expect(groomers.runs.find((r) => r.runId === RUN.northGlades)!.gate).toBe("above-ability");
  });
});

describe("bluebird spring day", () => {
  const p = plan(bluebirdSpring());

  it("follows the sun: east-facing first, south-facing at midday, west-facing late", () => {
    const east = firstIndex(p, RUN.morningGlory);
    const south = firstIndex(p, RUN.sunshineGroomer);
    const west = firstIndex(p, RUN.afternoonDelight);
    expect(east).toBe(0);
    expect(south).toBeGreaterThan(east);
    expect(west).toBeGreaterThan(south);
    // 3 p.m. MDT
    expect(Date.parse(runSteps(p)[west]!.at)).toBeGreaterThan(Date.parse("2027-04-10T21:00:00Z"));
  });

  it("rates the east face above the west face in the morning, and says it's softening", () => {
    expect(rank(p, RUN.morningGlory)).toBeLessThan(rank(p, RUN.afternoonDelight));
    expect(runSteps(p)[0]!.reason).toMatch(/east-facing and softening in the morning sun/i);
  });

  it("names the connector runs on a descent", () => {
    expect(runSteps(p)[0]!.path).toEqual([RUN.morningGlory, RUN.eastReturn]);
    expect(runSteps(p)[0]!.reason).toMatch(/East Return/);
  });

  it("rides one lift to the next when the run it wants starts at the second lift's top", () => {
    const i = p.itinerary.findIndex(
      (s, k) =>
        s.featureId === LIFT.baseExpress && p.itinerary[k + 1]?.featureId === LIFT.peakChair,
    );
    expect(i).toBeGreaterThanOrEqual(0);
    expect(p.itinerary[i + 1]!.reason).toMatch(/^Transfer to Peak Chair/);
  });
});

describe("windy day with the upper lifts on hold", () => {
  const p = plan(windyDay());

  it("keeps off the held lifts and their runs", () => {
    const held = new Set<string>([LIFT.peakChair, LIFT.sunnySide]);
    expect(liftSteps(p).some((s) => held.has(s.featureId))).toBe(false);
    for (const id of [RUN.summitBowl, RUN.sunshineGroomer, RUN.southGlades, RUN.ridgeRoad])
      expect(p.runs.find((r) => r.runId === id)!.gate).toBe("lift-hold");
    expect(p.zones.map((z) => z.liftId)).not.toContain(LIFT.peakChair);
  });

  it("favors the lee slope over the windward one", () => {
    expect(rank(p, RUN.morningGlory)).toBeLessThan(rank(p, RUN.afternoonDelight));
    const lee = p.runs.find((r) => r.runId === RUN.morningGlory)!;
    const windward = p.runs.find((r) => r.runId === RUN.afternoonDelight)!;
    expect(lee.points.wind).toBeGreaterThan(0);
    expect(windward.points.wind).toBeLessThan(0);
    expect(lee.reason).toMatch(/lee side of the W wind/);
  });
});

describe("early season", () => {
  const p = plan(earlySeason());

  it("only goes where it's open", () => {
    const open = new Set<string>([RUN.mainStreet, RUN.longGreen, RUN.bunnyLane]);
    expect(runSteps(p).length).toBeGreaterThan(0);
    for (const s of runSteps(p)) for (const id of s.path) expect(open.has(id)).toBe(true);
    expect(p.gated["run-closed"]).toBe(FIXTURE_RUNS.length - open.size);
  });

  it("keeps an expert on the hardest open run rather than the bunny hill", () => {
    expect(runSteps(p)[0]!.featureId).toBe(RUN.mainStreet);
    expect(runSteps(p).some((s) => s.featureId === RUN.bunnyLane)).toBe(false);
  });
});

const ABILITIES: Ability[] = ["green", "blue", "black", "expert"];
const PREFS: RiderPrefs[] = [
  NO_PREFS,
  { groomers: true, trees: false, steeps: false, park: false, avoidCrowds: true },
  { groomers: false, trees: true, steeps: true, park: true, avoidCrowds: false },
];

describe("every plan", () => {
  for (const [name, make] of Object.entries(SCENARIOS)) {
    for (const ability of ABILITIES) {
      for (const [i, prefs] of PREFS.entries()) {
        it(`${name}, ${ability}, prefs ${i}: skis only open runs within ability, off running lifts, in order`, () => {
          const s = make();
          const p = plan({ ...s, rider: { ...s.rider, ability, prefs } });
          const gates = new Map(p.runs.map((r) => [r.runId, r.gate]));
          const start = Date.parse(p.startTime);
          const end = Date.parse(p.endTime);
          let lastAt = start;
          p.itinerary.forEach((step, k) => {
            const at = Date.parse(step.at);
            expect(at).toBeGreaterThanOrEqual(lastAt);
            expect(at).toBeLessThanOrEqual(end);
            lastAt = at;
            const prev = p.itinerary[k - 1];
            if (step.kind === "run") {
              for (const id of step.path) {
                expect(gates.get(id)).toBeNull();
                expect(graph.runById.get(id)!.level).toBeLessThanOrEqual(ABILITY_LEVEL[ability]);
                const lift = graph.servingLift.get(id)!;
                expect(["open", "unknown"]).toContain(s.status.lifts[lift] ?? "unknown");
              }
              expect(prev?.kind).toBe("lift");
              expect(step.reason).toMatch(/^[A-Z0-9].*\.$/);
            } else {
              expect(["open", "unknown"]).toContain(s.status.lifts[step.featureId] ?? "unknown");
              if (prev?.kind === "lift")
                expect(graph.transfers.get(prev.featureId)).toContain(step.featureId);
              if (prev?.kind === "run") {
                const last = prev.path[prev.path.length - 1]!;
                expect(graph.feeds.get(last)).toContain(step.featureId);
              }
            }
          });
          const last = p.itinerary[p.itinerary.length - 1];
          if (last) expect(last.kind).toBe("run");
          for (const z of p.zones) expect(["open", "unknown"]).toContain(z.liftStatus);
        });
      }
    }
  }

  it("is the same plan every time for the same input", () => {
    expect(plan(bluebirdSpring())).toEqual(plan(bluebirdSpring()));
  });

  it("builds its own graph when none is passed", () => {
    expect(planDay(powderDay()).itinerary).toEqual(plan(powderDay()).itinerary);
  });

  it("notes missing weather and lift status and still plans", () => {
    const p = plan({ ...powderDay(), weather: [], status: { lifts: {}, runs: {} } });
    expect(p.notes.join(" ")).toMatch(/No weather data/);
    expect(p.notes.join(" ")).toMatch(/No live lift status/);
    expect(runSteps(p).length).toBeGreaterThan(0);
    expect(p.runs[0]!.points.unknownLift).toBeLessThan(0);
  });

  it("has no itinerary when nothing fits", () => {
    const s = earlySeason();
    const p = plan({
      ...s,
      status: {
        ...s.status,
        lifts: { ...s.status.lifts, [LIFT.baseExpress]: "closed", [LIFT.carpet]: "closed" },
      },
    });
    expect(p.itinerary).toEqual([]);
    expect(p.zones).toEqual([]);
    expect(p.notes.join(" ")).toMatch(/Nothing is open/);
  });

  it("rejects a start time it can't read", () => {
    expect(() =>
      plan({ ...powderDay(), rider: { ...powderDay().rider, startTime: "soon" } }),
    ).toThrow(/startTime/);
  });
});
