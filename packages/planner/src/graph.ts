import { liftFeatures, runFeatures, type LiftFeatures, type RunFeatures } from "./features.ts";
import {
  closestOnLine,
  distance,
  nearBox,
  projection,
  type Projection,
  type XY,
} from "./geometry.ts";
import type { PlannerLift, PlannerRun, ResortContext } from "./types.ts";
import {
  ACCESS_TOP_DROP_M,
  ACCESS_TOP_RADIUS_M,
  BASE_ELEVATION_BAND_M,
  BASE_RADIUS_M,
  FEED_RADIUS_M,
  JOIN_RADIUS_M,
  TRANSFER_RADIUS_M,
} from "./weights.ts";

/** Slack, meters, for elevations that disagree a little at a junction. */
const JUNCTION_SLACK_M = 20;
const MAX_PASSES = 12;

/**
 * How a resort's lifts and runs connect, from geometry alone, so it can be cached across status changes. Only direct
 * links are kept; the planner chains them through the runs that are open on the day.
 */
export type ResortGraph = {
  project: Projection;
  base: XY;
  runs: RunFeatures[];
  lifts: LiftFeatures[];
  runById: ReadonlyMap<string, RunFeatures>;
  liftById: ReadonlyMap<string, LiftFeatures>;
  /**
   * The run's serving lift: the nearest lift whose top station is at the run's top, or failing that the serving
   * lift of the run it branches off. Null when no lift reaches it.
   */
  servingLift: ReadonlyMap<string, string | null>;
  /** Runs that start at each lift's top, nearest first. */
  liftTopRuns: ReadonlyMap<string, readonly string[]>;
  /** Runs that start partway down each run. */
  branches: ReadonlyMap<string, readonly string[]>;
  /** Runs each run ends on. */
  flowsInto: ReadonlyMap<string, readonly string[]>;
  /** Lifts whose bottom station each run passes on its way down. */
  feeds: ReadonlyMap<string, readonly string[]>;
  /** Lifts whose bottom station is at each lift's top: unload and ride on. */
  transfers: ReadonlyMap<string, readonly string[]>;
  /** Lifts whose bottom is at a base area. */
  baseLifts: readonly string[];
  /** Lifts some run or lift delivers riders to, or that load at a base. */
  reachableLifts: ReadonlySet<string>;
  /** Distance from each lift's bottom station to the base, meters. */
  baseDistanceM: ReadonlyMap<string, number>;
};

type Hit = { distanceM: number; z: number | null };

/** Grid of runs by bounding box, so each lookup only measures runs near the point. */
class RunIndex {
  private readonly cells = new Map<string, RunFeatures[]>();
  private readonly size: number;

  constructor(runs: readonly RunFeatures[], size: number) {
    this.size = size;
    for (const r of runs) {
      const { minX, minY, maxX, maxY } = r.box;
      for (let i = Math.floor(minX / size); i <= Math.floor(maxX / size); i++) {
        for (let j = Math.floor(minY / size); j <= Math.floor(maxY / size); j++) {
          const key = `${i},${j}`;
          const list = this.cells.get(key);
          if (list) list.push(r);
          else this.cells.set(key, [r]);
        }
      }
    }
  }

  near(p: XY, radius: number): RunFeatures[] {
    const out = new Set<RunFeatures>();
    for (
      let i = Math.floor((p.x - radius) / this.size);
      i <= Math.floor((p.x + radius) / this.size);
      i++
    ) {
      for (
        let j = Math.floor((p.y - radius) / this.size);
        j <= Math.floor((p.y + radius) / this.size);
        j++
      ) {
        for (const r of this.cells.get(`${i},${j}`) ?? []) out.add(r);
      }
    }
    return [...out];
  }
}

function nearLine(p: XY, run: RunFeatures, radius: number): Hit | null {
  if (!nearBox(run.box, p, radius)) return null;
  let best: Hit | null = null;
  for (const line of run.path) {
    const c = closestOnLine(p, line);
    if (!best || c.distanceM < best.distanceM) best = c;
  }
  return best && best.distanceM <= radius ? best : null;
}

const atOrAbove = (z: number | null, ref: number | null, slack: number) =>
  z === null || ref === null || z >= ref - slack;

export function buildResortGraph(
  resort: Pick<ResortContext, "lat" | "lng" | "base">,
  runsIn: readonly PlannerRun[],
  liftsIn: readonly PlannerLift[],
): ResortGraph {
  const project = projection(resort.lng, resort.lat);
  const base = project(resort.base);
  const runs = runsIn
    .map((r) => runFeatures(r, project))
    .filter((r): r is RunFeatures => r !== null);
  const lifts = liftsIn
    .map((l) => liftFeatures(l, project))
    .filter((l): l is LiftFeatures => l !== null);
  const index = new RunIndex(runs, 500);

  // A run feeds a lift when it passes the bottom station on the way down, not when it merely starts beside it.
  const feeds = new Map<string, string[]>(runs.map((r) => [r.id, []]));
  for (const lift of lifts) {
    for (const run of index.near(lift.bottom, FEED_RADIUS_M)) {
      if (!run.isArea && distance(run.top, lift.bottom) <= FEED_RADIUS_M) continue;
      const hit = nearLine(lift.bottom, run, FEED_RADIUS_M);
      if (hit && atOrAbove(hit.z, lift.bottom.z, JUNCTION_SLACK_M))
        feeds.get(run.id)!.push(lift.id);
    }
  }

  const transfers = new Map<string, string[]>(
    lifts.map((a) => [
      a.id,
      lifts
        .filter(
          (b) =>
            b !== a &&
            distance(a.top, b.bottom) <= TRANSFER_RADIUS_M &&
            atOrAbove(a.top.z, b.bottom.z, JUNCTION_SLACK_M),
        )
        .map((b) => b.id),
    ]),
  );

  const bottoms = lifts.map((l) => l.bottom.z).filter((z): z is number => z !== null);
  const lowest = bottoms.length ? Math.min(...bottoms) : null;
  const baseDistanceM = new Map(lifts.map((l) => [l.id, distance(l.bottom, base)]));
  const baseLifts = lifts
    .filter(
      (l) =>
        baseDistanceM.get(l.id)! <= BASE_RADIUS_M ||
        (l.bottom.z !== null && lowest !== null && l.bottom.z - lowest <= BASE_ELEVATION_BAND_M),
    )
    .map((l) => l.id);
  const reachableLifts = new Set([
    ...baseLifts,
    ...[...feeds.values()].flat(),
    ...[...transfers.values()].flat(),
  ]);

  // Junctions: a run starting partway down another, and a run ending on another.
  const branches = new Map<string, string[]>(runs.map((r) => [r.id, []]));
  const branchesOff = new Map<string, string[]>(runs.map((r) => [r.id, []]));
  const flowsInto = new Map<string, string[]>(runs.map((r) => [r.id, []]));
  for (const run of runs) {
    for (const other of index.near(run.top, JOIN_RADIUS_M)) {
      if (other === run || distance(run.top, other.top) <= JOIN_RADIUS_M) continue;
      const hit = nearLine(run.top, other, JOIN_RADIUS_M);
      if (hit && atOrAbove(hit.z, run.top.z, JUNCTION_SLACK_M)) {
        branches.get(other.id)!.push(run.id);
        branchesOff.get(run.id)!.push(other.id);
      }
    }
    for (const other of index.near(run.bottom, JOIN_RADIUS_M)) {
      if (other === run || distance(run.bottom, other.bottom) <= JOIN_RADIUS_M) continue;
      const hit = nearLine(run.bottom, other, JOIN_RADIUS_M);
      if (hit && atOrAbove(run.bottom.z, hit.z, JUNCTION_SLACK_M))
        flowsInto.get(run.id)!.push(other.id);
    }
  }

  const liftTop = new Map<string, { run: string; d: number }[]>(lifts.map((l) => [l.id, []]));
  const serving = new Map<string, string | null>();
  for (const run of runs) {
    let best: { lift: string; d: number } | null = null;
    for (const l of lifts) {
      if (!reachableLifts.has(l.id) || !atOrAbove(l.top.z, run.top.z, ACCESS_TOP_DROP_M)) continue;
      // An area's highest vertex can sit away from the lift while its outline touches the top station.
      const d = Math.min(
        distance(l.top, run.top),
        run.isArea ? (nearLine(l.top, run, ACCESS_TOP_RADIUS_M)?.distanceM ?? Infinity) : Infinity,
      );
      if (d > ACCESS_TOP_RADIUS_M) continue;
      liftTop.get(l.id)!.push({ run: run.id, d });
      if (!best || d < best.d) best = { lift: l.id, d };
    }
    serving.set(run.id, best?.lift ?? null);
  }
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let changed = false;
    for (const run of runs) {
      if (serving.get(run.id)) continue;
      const parent = branchesOff.get(run.id)!.find((p) => serving.get(p));
      if (parent) {
        serving.set(run.id, serving.get(parent)!);
        changed = true;
      }
    }
    if (!changed) break;
  }

  return {
    project,
    base,
    runs,
    lifts,
    runById: new Map(runs.map((r) => [r.id, r])),
    liftById: new Map(lifts.map((l) => [l.id, l])),
    servingLift: serving,
    liftTopRuns: new Map(
      [...liftTop].map(([id, list]) => [id, list.sort((a, b) => a.d - b.d).map((x) => x.run)]),
    ),
    branches,
    flowsInto,
    feeds,
    transfers,
    baseLifts,
    reachableLifts,
    baseDistanceM,
  };
}
