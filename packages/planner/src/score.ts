import type { Conditions } from "./conditions.ts";
import { ABILITY_LEVEL, type RunFeatures } from "./features.ts";
import type { ResortGraph } from "./graph.ts";
import { sunFacing, sunPosition } from "./sun.ts";
import type { LiftStatus, PlannerStatus, ResortContext, RiderProfile } from "./types.ts";
import {
  CROWD_EARLY_END_HOUR,
  CROWD_RAMP_HOURS,
  EXPOSURE_GUST_KMH,
  FIT_BY_GAP,
  FLAT_LIGHT_CLOUD_PCT,
  FOG_CODES,
  FRESH_SNOW_FULL_CM,
  GLADED_EXPOSURE_SHARE,
  GROOMED_POWDER_SHARE,
  POWDER_SUN_FULL_CM,
  RESCORE_MINUTES,
  SPRING_TEMP_C,
  STEEPS_PITCH_DEG,
  STORM_RATE_CM_PER_H,
  SUN_MEMORY_HOURS,
  WEIGHTS,
  WIND_MEMORY_HOURS,
  WIND_NO_SNOW_SHARE,
  WIND_SNOW_FULL_CM,
  WIND_TRANSPORT_KMH,
  WINTER_SUN_SHARE,
  type ScoreTerm,
} from "./weights.ts";

const HOUR_MS = 60 * 60 * 1000;
const RAD = Math.PI / 180;

/** Why a run can't be in the plan. Checked before any scoring. */
export type Gate =
  "above-ability" | "run-closed" | "no-lift" | "lift-closed" | "lift-hold" | "lift-scheduled";

/** Which way the sun term reads for a run at a moment: what the reason sentence should say about it. */
export type SunMode = "powder" | "spring" | "winter";

/** The numbers behind a run's score at one moment, kept so the reason can quote them. */
export type ScoreFacts = {
  freshCm: number;
  sunMode: SunMode;
  /** Mean sun on the slope over the last few hours, 0 to 1, after cloud. */
  recentSun: number;
  windFromDeg: number | null;
  windKmh: number | null;
  gustKmh: number | null;
  /** +1 fully lee, -1 fully windward. */
  lee: number | null;
  flatLight: number;
  snowingCmPerH: number;
  groomedToday: boolean;
  localHour: number;
  liftStatus: LiftStatus;
};

export type RunScore = {
  runId: string;
  score: number;
  /** Weighted contribution of each term, in score points. */
  points: Partial<Record<ScoreTerm, number>>;
  facts: ScoreFacts;
};

const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const ramp = (x: number, from: number, to: number) => clamp((x - from) / (to - from));

const hourFormats = new Map<string, Intl.DateTimeFormat>();

/** Hours since local midnight at `t` in `timeZone`, e.g. 9.5 for 9:30. */
export function localHour(t: number, timeZone: string): number {
  let f = hourFormats.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      minute: "numeric",
      hourCycle: "h23",
    });
    hourFormats.set(timeZone, f);
  }
  const parts = f.formatToParts(t);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return (get("hour") % 24) + get("minute") / 60;
}

export type Scorer = {
  /** The first reason the run can't be skied today, or null when it can. */
  gate(runId: string): Gate | null;
  /** The run's score at `t`, rounded to the rescoring step so the sun moves in steps rather than every lap. */
  score(runId: string, t: number): RunScore;
};

export function createScorer(input: {
  graph: ResortGraph;
  status: PlannerStatus;
  conditions: Conditions;
  rider: Pick<RiderProfile, "ability" | "prefs">;
  resort: Pick<ResortContext, "lat" | "lng" | "timezone">;
}): Scorer {
  const { graph, status, conditions, rider, resort } = input;
  const ability = ABILITY_LEVEL[rider.ability];
  const prefs = rider.prefs;
  const step = RESCORE_MINUTES * 60_000;
  const fallbackElevation =
    graph.base.z ?? graph.lifts.reduce<number | null>((z, l) => z ?? l.top.z, null) ?? 2500;
  const reachable = [...graph.reachableLifts].map((id) => graph.baseDistanceM.get(id) ?? 0);
  const farthest = Math.max(1, ...reachable);

  const liftStatus = (runId: string): LiftStatus => {
    const lift = graph.servingLift.get(runId);
    return lift ? (status.lifts[lift] ?? "unknown") : "unknown";
  };

  const gate = (runId: string): Gate | null => {
    const run = graph.runById.get(runId);
    if (!run) return "no-lift";
    if (run.level > ability) return "above-ability";
    if (status.runs[runId]?.status === "closed") return "run-closed";
    if (!graph.servingLift.get(runId)) return "no-lift";
    const ls = liftStatus(runId);
    switch (ls) {
      case "closed":
        return "lift-closed";
      case "hold":
        return "lift-hold";
      case "scheduled":
        return "lift-scheduled";
      case "open":
      case "unknown":
        return null;
      default: {
        const unreachable: never = ls;
        return unreachable;
      }
    }
  };

  const suns = new Map<number, ReturnType<typeof sunPosition>[]>();
  /** The sun at `t` and every hour back over its memory, newest first. */
  const sunHistory = (t: number) => {
    let s = suns.get(t);
    if (!s) {
      s = Array.from({ length: SUN_MEMORY_HOURS + 1 }, (_, k) =>
        sunPosition(resort.lat, resort.lng, t - k * HOUR_MS),
      );
      suns.set(t, s);
    }
    return s;
  };

  const hours = new Map<number, number>();
  const hourAt = (t: number) => {
    let h = hours.get(t);
    if (h === undefined) {
      h = localHour(t, resort.timezone);
      hours.set(t, h);
    }
    return h;
  };

  type Weather = ReturnType<typeof weatherAt>;
  const weatherAt = (elevation: number, t: number) => {
    const mean = conditions.meanWind(elevation, t, WIND_MEMORY_HOURS);
    return {
      fresh24: conditions.snowfall(elevation, t, 24),
      fresh72: conditions.snowfall(elevation, t, 72),
      snowingCmPerH: conditions.snowfall(elevation, t, 1),
      cloud: conditions.cloudCoverPct(elevation, t) ?? 0,
      temp: conditions.temperatureC(elevation, t),
      code: conditions.weatherCode(elevation, t),
      mean,
      now: conditions.wind(elevation, t),
    };
  };
  const weathers = new Map<number, Map<number, Weather>>();
  /** Weather at `t` for an elevation rounded to the nearest 10 m, which is finer than the forecast resolves. */
  const weather = (elevationM: number, t: number): Weather => {
    const z = Math.round(elevationM / 10) * 10;
    let byZ = weathers.get(t);
    if (!byZ) {
      byZ = new Map();
      weathers.set(t, byZ);
    }
    let w = byZ.get(z);
    if (!w) {
      w = weatherAt(z, t);
      byZ.set(z, w);
    }
    return w;
  };

  const memo = new Map<number, Map<string, RunScore>>();

  const compute = (run: RunFeatures, t: number): RunScore => {
    const points: Partial<Record<ScoreTerm, number>> = {};
    const add = (term: ScoreTerm, value: number) => {
      if (value !== 0) points[term] = WEIGHTS[term] * value;
    };
    const w = weather(run.meanElevationM ?? fallbackElevation, t);
    const live = status.runs[run.id];
    const groomedToday = live?.status === "groomed" || live?.groomed === true;
    const groomed = groomedToday || run.grooming === "groomed";

    // Fresh snow, less where the cats have packed it.
    const freshCm = w.fresh24;
    add("freshSnow", clamp(freshCm / FRESH_SNOW_FULL_CM) * (groomed ? GROOMED_POWDER_SHARE : 1));

    // Sun: bakes powder, softens spring snow, and is pleasant otherwise. Cloud takes the edge off all three.
    const clear = 1 - clamp(w.cloud / 100);
    const history = sunHistory(t);
    const aspect = run.aspectDeg;
    const facingNow = aspect === null ? 0 : sunFacing(history[0]!, aspect) * clear;
    const recentSun =
      aspect === null
        ? 0
        : (history.reduce((s, sun) => s + sunFacing(sun, aspect), 0) / history.length) * clear;
    const powder = clamp(w.fresh72 / POWDER_SUN_FULL_CM);
    const warmth = w.temp === null ? 0 : ramp(w.temp, SPRING_TEMP_C.cold, SPRING_TEMP_C.warm);
    add(
      "sun",
      powder * -recentSun +
        (1 - powder) * (warmth * recentSun + (1 - warmth) * WINTER_SUN_SHARE * facingNow),
    );
    const sunMode: SunMode = powder >= 0.5 ? "powder" : warmth >= 0.5 ? "spring" : "winter";

    // Wind: lee slopes collect what windward ones lose, and big gusts make open terrain miserable.
    const { mean, now } = w;
    let lee: number | null = null;
    if (mean && aspect !== null) {
      lee = Math.cos((aspect - (mean.fromDeg + 180)) * RAD);
      const transport = ramp(mean.speedKmh, WIND_TRANSPORT_KMH.start, WIND_TRANSPORT_KMH.full);
      const snowToMove = Math.max(WIND_NO_SNOW_SHARE, clamp(w.fresh72 / WIND_SNOW_FULL_CM));
      const exposure =
        (now ? ramp(now.gustKmh, EXPOSURE_GUST_KMH.start, EXPOSURE_GUST_KMH.full) : 0) *
        (run.gladed ? GLADED_EXPOSURE_SHARE : 1);
      add("wind", clamp(lee * transport * snowToMove - 0.5 * exposure, -1, 1));
    }

    // Trees when it's snowing or the light is flat.
    const { snowingCmPerH, code } = w;
    const flatLight = Math.max(
      clamp(snowingCmPerH / STORM_RATE_CM_PER_H),
      ramp(w.cloud, FLAT_LIGHT_CLOUD_PCT.start, FLAT_LIGHT_CLOUD_PCT.full),
      code !== null && FOG_CODES.includes(code) ? 1 : 0,
    );
    if (run.gladed) add("stormTrees", flatLight);

    const gap = Math.max(0, ability - run.level);
    add("difficultyFit", FIT_BY_GAP[Math.min(gap, FIT_BY_GAP.length - 1)]!);

    if (prefs.groomers) add("groomers", groomed ? 1 : run.grooming === "ungroomed" ? -0.6 : 0);
    if (prefs.trees && run.gladed) add("treesPref", 1);
    if (prefs.steeps) {
      add(
        "steeps",
        run.pitchDeg !== null
          ? 2 * ramp(run.pitchDeg, STEEPS_PITCH_DEG.flat, STEEPS_PITCH_DEG.steep) - 1
          : run.level >= 3
            ? 0.5
            : -0.5,
      );
    }
    if (run.park) add("park", prefs.park ? 1 : -1);

    const hour = hourAt(t);
    if (prefs.avoidCrowds) {
      const early = clamp((CROWD_EARLY_END_HOUR - hour) / CROWD_RAMP_HOURS);
      const lift = graph.servingLift.get(run.id);
      const far = lift ? (graph.baseDistanceM.get(lift) ?? 0) / farthest : 0;
      add("crowds", early * (2 * far - 1));
    }

    const ls = liftStatus(run.id);
    if (ls === "unknown") add("unknownLift", -1);

    const score = Object.values(points).reduce((s, p) => s + p, 0);
    return {
      runId: run.id,
      score,
      points,
      facts: {
        freshCm,
        sunMode,
        recentSun,
        windFromDeg: mean?.fromDeg ?? null,
        windKmh: mean?.speedKmh ?? null,
        gustKmh: now?.gustKmh ?? null,
        lee,
        flatLight,
        snowingCmPerH,
        groomedToday,
        localHour: hour,
        liftStatus: ls,
      },
    };
  };

  return {
    gate,
    score(runId, t) {
      const bucket = Math.floor(t / step) * step;
      let scores = memo.get(bucket);
      if (!scores) {
        scores = new Map();
        memo.set(bucket, scores);
      }
      let s = scores.get(runId);
      if (!s) {
        const run = graph.runById.get(runId);
        if (!run) throw new Error(`unknown run ${runId}`);
        s = compute(run, bucket);
        scores.set(runId, s);
      }
      return s;
    },
  };
}
