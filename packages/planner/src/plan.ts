import { createConditions } from "./conditions.ts";
import type { RunFeatures } from "./features.ts";
import { buildResortGraph, type ResortGraph } from "./graph.ts";
import { lowerFirst, runReason } from "./reason.ts";
import { createScorer, type Gate, type RunScore, type Scorer } from "./score.ts";
import type { LiftStatus, PlanInput, RunDifficulty } from "./types.ts";
import {
  DEFAULT_RUN_LENGTH_M,
  HOP_COST,
  LIFT_WAIT_S,
  LOOKAHEAD,
  MAX_CONNECTORS,
  MAX_HOURS,
  RESCORE_MINUTES,
  REPEAT_RUN_PENALTY,
  REPEAT_RUN_PENALTY_MAX,
  SKI_SPEED_MPS,
  TRANSFER_COST,
  ZONE_TOP_RUNS,
  type ScoreTerm,
} from "./weights.ts";

const HOUR_MS = 60 * 60 * 1000;
/** Taken off a descent that ends nowhere a lift runs, so it is only picked when nothing else is left. */
const DEAD_END_PENALTY = 10;

export type PlannedRun = {
  runId: string;
  name: string | null;
  difficulty: RunDifficulty;
  servingLiftId: string | null;
  /** Score at the start time. Gated runs are scored too, so you can see what a closed lift is costing. */
  score: number;
  points: Partial<Record<ScoreTerm, number>>;
  gate: Gate | null;
  reason: string;
  aspectDeg: number | null;
  meanElevationM: number | null;
  pitchDeg: number | null;
  gladed: boolean;
};

export type Zone = {
  liftId: string;
  liftName: string | null;
  liftStatus: LiftStatus;
  rank: number;
  /** Mean of the zone's best few runs at the start time. */
  score: number;
  /** The zone's skiable runs, best first. */
  runIds: string[];
  reason: string;
  /** Zones you can ski or ride into from this one's top. */
  neighborLiftIds: string[];
};

export type ItineraryStep =
  | { kind: "lift"; featureId: string; name: string | null; at: string; reason: string }
  | {
      kind: "run";
      featureId: string;
      name: string | null;
      difficulty: RunDifficulty;
      at: string;
      score: number;
      reason: string;
      /** Every run skied on this descent, in order: connectors onto the run, the run, and connectors to the lift. */
      path: string[];
    };

export type Plan = {
  resortSlug: string;
  startTime: string;
  endTime: string;
  zones: Zone[];
  /** Lift and run steps in order: each lift is followed by the run skied off it, or by the lift it transfers to. */
  itinerary: ItineraryStep[];
  /** Every run, skiable ones best first, then the gated ones. */
  runs: PlannedRun[];
  /** Feature ids for the map: the itinerary's lifts and runs in order, then the top zone and its runs. */
  highlightFeatureIds: string[];
  gated: Partial<Record<Gate, number>>;
  /** Caveats about the inputs, in plain words. */
  notes: string[];
};

/** One way down from a lift's top: onto the main run by `before`, down it, and by `after` to the lift `next`. */
type Descent = { runId: string; before: string[]; after: string[]; next: string | null };
/** A lap from a lift: optionally transferring to another lift at its top first. */
type Option = Descent & { via: string | null };

const round2 = (x: number) => Math.round(x * 100) / 100;

function topMean(scores: number[]): number {
  const top = scores.sort((a, b) => b - a).slice(0, ZONE_TOP_RUNS);
  return top.length ? top.reduce((s, v) => s + v, 0) / top.length : -Infinity;
}

/** Every way down from `liftId`'s top through runs that pass the gates, to each running lift they reach. */
function descentsFrom(
  graph: ResortGraph,
  liftId: string,
  eligible: ReadonlySet<string>,
  rideable: ReadonlySet<string>,
): Descent[] {
  const reached = new Map<string, string[]>();
  const queue: string[] = [];
  for (const r of graph.liftTopRuns.get(liftId) ?? []) {
    if (eligible.has(r) && !reached.has(r)) {
      reached.set(r, []);
      queue.push(r);
    }
  }
  while (queue.length) {
    const s = queue.shift()!;
    const before = reached.get(s)!;
    if (before.length >= MAX_CONNECTORS) continue;
    for (const r of graph.branches.get(s) ?? []) {
      if (eligible.has(r) && !reached.has(r)) {
        reached.set(r, [...before, s]);
        queue.push(r);
      }
    }
  }

  const out: Descent[] = [];
  for (const [runId, before] of reached) {
    const seen = new Map<string, string[]>([[runId, []]]);
    const q = [runId];
    const lifts = new Map<string, string[]>();
    while (q.length) {
      const s = q.shift()!;
      const after = seen.get(s)!;
      for (const l of graph.feeds.get(s) ?? [])
        if (rideable.has(l) && !lifts.has(l)) lifts.set(l, after);
      if (after.length >= MAX_CONNECTORS) continue;
      for (const n of graph.flowsInto.get(s) ?? []) {
        if (eligible.has(n) && !seen.has(n)) {
          seen.set(n, [...after, n]);
          q.push(n);
        }
      }
    }
    if (lifts.size === 0) out.push({ runId, before, after: [], next: null });
    for (const [next, after] of lifts) out.push({ runId, before, after, next });
  }
  return out;
}

type Planner = {
  graph: ResortGraph;
  scorer: Scorer;
  options: ReadonlyMap<string, readonly Option[]>;
  /** Lift rides from each rideable lift to every lift it can get to. */
  hops: ReadonlyMap<string, ReadonlyMap<string, number>>;
};

function hopsFrom(options: Planner["options"], start: string): Map<string, number> {
  const out = new Map([[start, 0]]);
  const queue = [start];
  while (queue.length) {
    const at = queue.shift()!;
    for (const o of options.get(at) ?? []) {
      if (o.next && !out.has(o.next)) {
        out.set(o.next, out.get(at)! + 1);
        queue.push(o.next);
      }
    }
  }
  return out;
}

const liftLabel = (graph: ResortGraph, id: string) =>
  graph.liftById.get(id)?.name ?? "an unnamed lift";
const runLabel = (graph: ResortGraph, id: string) =>
  graph.runById.get(id)?.name ?? "an unnamed run";

function list(names: readonly string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function buildItinerary(p: Planner, start: number, end: number, notes: string[]): ItineraryStep[] {
  const { graph, scorer } = p;
  const steps: ItineraryStep[] = [];
  const ridden = new Map<string, number>();
  const step = RESCORE_MINUTES * 60_000;

  const mainRuns = new Map(
    [...p.options].map(([id, options]) => [
      id,
      [...new Set(options.filter((o) => o.via === null).map((o) => o.runId))],
    ]),
  );
  const repeat = (runId: string) =>
    Math.min(REPEAT_RUN_PENALTY_MAX, REPEAT_RUN_PENALTY * (ridden.get(runId) ?? 0));
  const lap = (runId: string, t: number) => scorer.score(runId, t).score - repeat(runId);
  type Potential = { value: number; target: string };
  /**
   * Where each lift leads at `t`: the best lap you could take from any lift reachable from it, less the rides it takes
   * to get there.
   */
  const potentials = (t: number) => {
    const values = new Map(
      [...mainRuns].map(([id, runs]) => [
        id,
        runs.reduce((best, r) => Math.max(best, lap(r, t)), -Infinity),
      ]),
    );
    const out = new Map<string, Potential>();
    for (const [from, hops] of p.hops) {
      let best: Potential | null = null;
      for (const [to, n] of hops) {
        const value = values.get(to)! - HOP_COST * n;
        if (!best || value > best.value) best = { value, target: to };
      }
      if (best) out.set(from, best);
    }
    return out;
  };

  const hasRuns = (id: string) => (p.options.get(id)?.length ?? 0) > 0;
  const bases = graph.baseLifts.filter((id) => p.options.has(id) && hasRuns(id));
  const pool = bases.length ? bases : [...p.options.keys()].filter(hasRuns);
  if (pool.length === 0) return steps;
  if (!bases.length)
    notes.push("No base lift is open with terrain for you, so the plan starts up the mountain.");

  const first = potentials(start);
  let at = pool.sort(
    (a, b) => (first.get(b)?.value ?? -Infinity) - (first.get(a)?.value ?? -Infinity),
  )[0]!;
  let previous: string | null = null;
  let t = start;

  while (t < end) {
    const options = p.options.get(at)!;
    if (options.length === 0) {
      notes.push(
        `Nothing you can ski from the top of ${liftLabel(graph, at)}, so the plan ends there.`,
      );
      break;
    }
    const now = potentials(t);
    const later = potentials(t + step);
    let pick: { option: Option; value: number } | null = null;
    for (const o of options) {
      const ahead = o.next ? (later.get(o.next)?.value ?? 0) : -DEAD_END_PENALTY;
      const value = lap(o.runId, t) + LOOKAHEAD * ahead - (o.via ? TRANSFER_COST : 0);
      if (!pick || value > pick.value) pick = { option: o, value };
    }
    const o = pick!.option;
    const run = graph.runById.get(o.runId)!;
    const lifts = o.via ? [at, o.via] : [at];
    const rideMs = lifts.reduce(
      (s, id) => s + (LIFT_WAIT_S + graph.liftById.get(id)!.rideS) * 1000,
      0,
    );
    const skiMs = [...o.before, o.runId, ...o.after].reduce((s, id) => {
      const r = graph.runById.get(id)!;
      return s + ((r.lengthM ?? DEFAULT_RUN_LENGTH_M) / SKI_SPEED_MPS) * 1000;
    }, 0);
    if (t + rideMs + skiMs > end && steps.length > 0) break;

    let rideAt = t;
    lifts.forEach((liftId, i) => {
      const target = now.get(liftId)?.target;
      const name = liftLabel(graph, liftId);
      const toward = target && target !== liftId ? liftLabel(graph, target) : null;
      let reason: string;
      if (i === 0 && o.via) reason = `Ride ${name} up to ${liftLabel(graph, o.via)}.`;
      else if (i > 0)
        reason = toward ? `Transfer to ${name} on the way to ${toward}.` : `Transfer to ${name}.`;
      else if (previous === null)
        reason = toward
          ? `Start on ${name} to work toward ${toward}.`
          : `Start on ${name}: it has the best terrain for you right now.`;
      else if (previous === liftId)
        reason = `Another lap on ${name}: it still has the best runs nearby.`;
      else
        reason = toward
          ? `On to ${name} on the way to ${toward}.`
          : `Over to ${name}, the best zone from here right now.`;
      steps.push({
        kind: "lift",
        featureId: liftId,
        name: graph.liftById.get(liftId)!.name,
        at: new Date(rideAt).toISOString(),
        reason,
      });
      rideAt += (LIFT_WAIT_S + graph.liftById.get(liftId)!.rideS) * 1000;
    });

    const ridingFrom = lifts[lifts.length - 1]!;
    const s = scorer.score(run.id, t);
    let suffix = "";
    if (o.before.length)
      suffix += `, reached by way of ${list(o.before.map((id) => runLabel(graph, id)))}`;
    const after = o.after.map((id) => runLabel(graph, id));
    if (o.next && o.next !== ridingFrom)
      suffix += after.length
        ? `, then ${list(after)} to ${liftLabel(graph, o.next)}`
        : `, ending at ${liftLabel(graph, o.next)}`;
    else if (o.next && after.length)
      suffix += `, then ${list(after)} back to ${liftLabel(graph, o.next)}`;
    const base = runReason(run, s);
    steps.push({
      kind: "run",
      featureId: run.id,
      name: run.name,
      difficulty: run.difficulty,
      at: new Date(rideAt).toISOString(),
      score: round2(s.score),
      reason: suffix ? `${base.slice(0, -1)}${suffix}.` : base,
      path: [...o.before, run.id, ...o.after],
    });

    ridden.set(run.id, (ridden.get(run.id) ?? 0) + 1);
    t += rideMs + skiMs;
    previous = ridingFrom;
    if (!o.next) {
      notes.push(
        `${run.name ?? "The last run"} doesn't lead back to a running lift, so the plan ends there.`,
      );
      break;
    }
    at = o.next;
  }
  return steps;
}

/** Where to ski and in what order, with a reason for each step. Pure: the same input always gives the same plan. */
export function planDay(input: PlanInput): Plan {
  const { resort, status, rider } = input;
  const graph = input.graph ?? buildResortGraph(resort, input.runs, input.lifts);
  const conditions = createConditions(input.weather);
  const scorer = createScorer({ graph, status, conditions, rider, resort });
  const start = new Date(rider.startTime).getTime();
  if (!Number.isFinite(start)) throw new Error(`invalid startTime: ${String(rider.startTime)}`);
  const hours = Math.min(MAX_HOURS, Math.max(0, rider.hours));
  const end = start + hours * HOUR_MS;
  const notes: string[] = [];

  if (!conditions.known)
    notes.push("No weather data, so snow, sun, and wind don't count toward the plan.");
  if (graph.lifts.every((l) => (status.lifts[l.id] ?? "unknown") === "unknown"))
    notes.push("No live lift status, so every lift is treated as possibly open.");

  const gates = new Map(graph.runs.map((r) => [r.id, scorer.gate(r.id)]));
  const eligible = new Set(graph.runs.filter((r) => gates.get(r.id) === null).map((r) => r.id));
  const rideable = new Set(
    graph.lifts
      .filter((l) => {
        const s = status.lifts[l.id] ?? "unknown";
        return graph.reachableLifts.has(l.id) && (s === "open" || s === "unknown");
      })
      .map((l) => l.id),
  );
  const descents = new Map(
    [...rideable].map((id) => [id, descentsFrom(graph, id, eligible, rideable)]),
  );
  const options = new Map<string, Option[]>(
    [...rideable].map((id) => [
      id,
      [
        ...descents.get(id)!.map((d) => ({ ...d, via: null })),
        ...(graph.transfers.get(id) ?? [])
          .filter((b) => rideable.has(b))
          .flatMap((b) => descents.get(b)!.map((d) => ({ ...d, via: b }))),
      ],
    ]),
  );
  const hops = new Map([...rideable].map((id) => [id, hopsFrom(options, id)]));

  const scored: { run: RunFeatures; s: RunScore; gate: Gate | null }[] = graph.runs.map((run) => ({
    run,
    s: scorer.score(run.id, start),
    gate: gates.get(run.id)!,
  }));
  scored.sort((a, b) => Number(a.gate !== null) - Number(b.gate !== null) || b.s.score - a.s.score);

  const runs: PlannedRun[] = scored.map(({ run, s, gate }) => ({
    runId: run.id,
    name: run.name,
    difficulty: run.difficulty,
    servingLiftId: graph.servingLift.get(run.id) ?? null,
    score: round2(s.score),
    points: Object.fromEntries(Object.entries(s.points).map(([k, v]) => [k, round2(v)])),
    gate,
    reason: runReason(run, s),
    aspectDeg: run.aspectDeg === null ? null : Math.round(run.aspectDeg),
    meanElevationM: run.meanElevationM === null ? null : Math.round(run.meanElevationM),
    pitchDeg: run.pitchDeg === null ? null : Math.round(run.pitchDeg * 10) / 10,
    gladed: run.gladed,
  }));

  const byLift = new Map<string, PlannedRun[]>();
  for (const r of runs) {
    if (r.gate !== null || !r.servingLiftId || !rideable.has(r.servingLiftId)) continue;
    const zoneRuns = byLift.get(r.servingLiftId) ?? [];
    zoneRuns.push(r);
    byLift.set(r.servingLiftId, zoneRuns);
  }
  const zones: Zone[] = [...byLift]
    .map(([liftId, zoneRuns]) => ({
      liftId,
      liftName: graph.liftById.get(liftId)?.name ?? null,
      liftStatus: status.lifts[liftId] ?? ("unknown" as const),
      rank: 0,
      score: round2(topMean(zoneRuns.map((r) => r.score))),
      runIds: zoneRuns.map((r) => r.runId),
      reason: `${liftLabel(graph, liftId)}: ${lowerFirst(zoneRuns[0]!.reason)}`,
      neighborLiftIds: [
        ...new Set(
          options
            .get(liftId)!
            .map((o) => o.next)
            .filter((n): n is string => n !== null && n !== liftId && byLift.has(n)),
        ),
      ],
    }))
    .sort((a, b) => b.score - a.score)
    .map((z, i) => ({ ...z, rank: i + 1 }));

  const itinerary = buildItinerary({ graph, scorer, options, hops }, start, end, notes);
  if (itinerary.length === 0)
    notes.push("Nothing is open that fits your ability, so there is no itinerary.");

  const highlight = new Set<string>();
  for (const s of itinerary) {
    if (s.kind === "run") for (const id of s.path) highlight.add(id);
    else highlight.add(s.featureId);
  }
  if (zones[0]) for (const id of [zones[0].liftId, ...zones[0].runIds]) highlight.add(id);
  const gated: Partial<Record<Gate, number>> = {};
  for (const g of gates.values()) if (g) gated[g] = (gated[g] ?? 0) + 1;

  return {
    resortSlug: resort.slug,
    startTime: new Date(start).toISOString(),
    endTime: new Date(end).toISOString(),
    zones,
    itinerary,
    runs,
    highlightFeatureIds: [...highlight],
    gated,
    notes,
  };
}
