"use client";

import type { WindModel, WindStop } from "@firstchair/weather/wind";
import { useEffect, useMemo } from "react";

import type { WindScene } from "@/lib/map/feature-overlay";
import type { WindPreference } from "@/lib/map/layer-state";
import type { ResortFeatures, ResortLift } from "@/lib/map/resort-features";
import { windBox } from "@/lib/map/wind-particles";
import type { FeatureLiveStatus } from "@/lib/status/live";
import { timelineStore } from "@/lib/timeline/store";
import { useTimeline } from "@/lib/timeline/use-timeline";

import { riskKey, windHoldRisks, windyDay, type WindHoldRisk } from "./exposure";

/** The wind layer for the resort on screen, as the rail, Lifts panel, and HUD read it. */
export type WindOverlay = {
  model: WindModel | null;
  preference: WindPreference;
  /** What auto picks for the local day around the timeline moment: on unless the summit stays calm. */
  autoOn: boolean;
  visible: boolean;
  lifts: readonly ResortLift[];
  live: ReadonlyMap<string, FeatureLiveStatus> | null;
  timeZone: string;
};

/** Risks are read at the quarter hour so badges and the Lifts panel agree and React isn't asked to re-render per frame. */
export const RISK_STEP_MS = 15 * 60 * 1000;
export const riskMoment = (t: number) => Math.round(t / RISK_STEP_MS) * RISK_STEP_MS;

function* flowPositions(
  features: ResortFeatures | null,
  points: readonly { lngLat: readonly [number, number] }[],
) {
  for (const p of points) yield p.lngLat;
  if (!features) return;
  for (const lift of features.lifts) {
    yield* lift.stations;
    for (const line of lift.lines) yield* line;
  }
  for (const run of features.runs) for (const line of run.lines) yield* line;
}

type WindOverlayInputs = {
  model: WindModel | null;
  features: ResortFeatures | null;
  points: readonly { lngLat: readonly [number, number] }[];
  center: readonly [number, number] | null;
  timeZone: string;
  live: ReadonlyMap<string, FeatureLiveStatus> | null;
  preference: WindPreference;
  /** Hands the map what to draw, or null to clear it. Called on timeline changes, outside React renders. */
  push: (scene: WindScene | null) => void;
};

const stopsKey = (stops: readonly WindStop[]) =>
  stops
    .map((s) => `${s.speedKmh.toFixed(1)}/${s.gustKmh.toFixed(1)}/${s.fromDeg.toFixed(0)}`)
    .join(",");

/**
 * Drives the wind layer from the timeline: auto turns it on for windy days, `?wind=` overrides that, and while it is
 * visible every timeline change hands the map the wind profile and the lifts at risk, without re-rendering React.
 */
export function useWindOverlay({
  model,
  features,
  points,
  center,
  timeZone,
  live,
  preference,
  push,
}: WindOverlayInputs): WindOverlay {
  const autoOn = useTimeline((s) => windyDay(model, s.t.getTime(), timeZone));
  const visible = model !== null && (preference === "on" || (preference === "auto" && autoOn));
  const lng = center?.[0];
  const lat = center?.[1];
  const box = useMemo(
    () =>
      lng === undefined || lat === undefined
        ? null
        : windBox([lng, lat], flowPositions(features, points)),
    [features, points, lng, lat],
  );
  const lifts = useMemo(() => features?.lifts ?? [], [features]);

  useEffect(() => {
    if (!visible || !model || !box) {
      push(null);
      return;
    }
    let key = "";
    let atRisk: ReadonlySet<string> = new Set();
    let atRiskKey = "";
    const send = () => {
      const { t, range } = timelineStore.getState();
      const stops = model.profileAt(t);
      const risks = windHoldRisks(lifts, model, riskMoment(t.getTime()), { live, now: range.now });
      const nextRiskKey = riskKey(risks);
      if (nextRiskKey !== atRiskKey) {
        atRiskKey = nextRiskKey;
        atRisk = new Set(risks.keys());
      }
      const next = `${stopsKey(stops)}|${atRiskKey}`;
      if (next === key) return;
      key = next;
      push({ box, stops, atRisk });
    };
    send();
    const unsubscribe = timelineStore.subscribe(send);
    return () => {
      unsubscribe();
      push(null);
    };
  }, [visible, model, box, lifts, live, push]);

  return useMemo(
    () => ({ model, preference, autoOn, visible, lifts, live, timeZone }),
    [model, preference, autoOn, visible, lifts, live, timeZone],
  );
}

const EMPTY_RISKS: ReadonlyMap<string, WindHoldRisk> = new Map();

/**
 * Lifts at risk of a wind hold at the timeline moment, keyed by feature id. Empty while the wind layer is off, so the
 * Lifts panel and rail only flag lifts the map is badging.
 */
export function useWindRisks(wind: WindOverlay | null): ReadonlyMap<string, WindHoldRisk> {
  const model = wind?.visible ? wind.model : null;
  const lifts = wind?.lifts;
  const live = wind?.live ?? null;
  const moment = useTimeline((s) => (model ? riskMoment(s.t.getTime()) : 0));
  const now = useTimeline((s) => s.range.now);
  return useMemo(
    () => (model && lifts ? windHoldRisks(lifts, model, moment, { live, now }) : EMPTY_RISKS),
    [model, lifts, live, moment, now],
  );
}

/** Summit wind at the timeline moment, at the quarter hour, or null with no wind data. */
export function useSummitWind(model: WindModel | null): WindStop | null {
  const moment = useTimeline((s) => (model ? riskMoment(s.t.getTime()) : 0));
  return useMemo(() => {
    const stops = model?.profileAt(moment) ?? [];
    return stops[stops.length - 1] ?? null;
  }, [model, moment]);
}
