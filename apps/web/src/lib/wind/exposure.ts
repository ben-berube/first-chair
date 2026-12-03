import type { Position } from "@firstchair/geo";
import type { PointName } from "@firstchair/weather";
import { bandFor, type WindModel } from "@firstchair/weather/wind";

import type { ResortLift } from "@/lib/map/resort-features";
import type { FeatureLiveStatus } from "@/lib/status/live";

import {
  DETACHABLE_MIN_SEATS,
  FEED_WINS_WITHIN_MS,
  LOW_WIND_KMH,
  WIND_HOLD_GUST_KMH,
  type WindLiftClass,
} from "./thresholds";

/** A lift whose top station's band gusts over its class's threshold at the moment asked about. */
export type WindHoldRisk = {
  liftId: string;
  liftClass: WindLiftClass;
  band: PointName;
  gustKmh: number;
  thresholdKmh: number;
};

const EXPRESS_NAME = /\b(express|high[- ]speed|superchair)\b/i;

/**
 * Which wind-hold threshold a lift answers to. Chairs go by OSM's `detachable` tag, and where that is missing by
 * name ("Express") or six or more seats; anything else counts as fixed-grip. Lifts of unknown type are treated as
 * fixed-grip too.
 */
export function liftWindClass(
  lift: Pick<ResortLift, "liftKind" | "detachable" | "occupancy" | "name">,
): WindLiftClass {
  switch (lift.liftKind) {
    case "tram":
    case "gondola":
      return "gondola";
    case "surface":
      return "surface";
    case "chair": {
      if (lift.detachable === true) return "detachable";
      if (lift.detachable === false) return "fixed-grip";
      const express =
        EXPRESS_NAME.test(lift.name ?? "") || (lift.occupancy ?? 0) >= DETACHABLE_MIN_SEATS;
      return express ? "detachable" : "fixed-grip";
    }
    case "other":
      return "fixed-grip";
    default: {
      const unreachable: never = lift.liftKind;
      return unreachable;
    }
  }
}

const zOf = (p: Position) => (Number.isFinite(p[2]) ? p[2]! : null);

/**
 * Mapped elevation of a lift's top station: the highest station with one, else the highest point of its line. Null
 * where OpenSkiData gives no elevations at all.
 */
export function liftTopElevation(lift: Pick<ResortLift, "stations" | "lines">): number | null {
  const pick = (ps: readonly Position[]) => {
    const zs = ps.map(zOf).filter((z): z is number => z !== null);
    return zs.length ? Math.max(...zs) : null;
  };
  return pick(lift.stations) ?? pick(lift.lines.flat());
}

export type WindHoldOptions = {
  /** Live lift status by feature id, for the resort the lifts belong to. */
  live?: ReadonlyMap<string, FeatureLiveStatus> | null;
  /** The present, epoch ms: the feed only speaks for moments near it. */
  now: number;
};

/**
 * Lifts likely to go on wind hold at `t`: each lift's top station picks the band of the weather point nearest its
 * elevation (the summit where it has none), and the band's gust is compared with the lift class's threshold. When `t`
 * is within an hour of now and the status feed says a lift is open, the feed wins and the lift isn't flagged.
 */
export function windHoldRisks(
  lifts: readonly ResortLift[],
  model: WindModel | null,
  t: number,
  { live = null, now }: WindHoldOptions,
): Map<string, WindHoldRisk> {
  const out = new Map<string, WindHoldRisk>();
  if (!model) return out;
  const stops = model.profileAt(t);
  const highest = stops[stops.length - 1];
  if (!highest) return out;
  const feedApplies = Math.abs(t - now) <= FEED_WINS_WITHIN_MS;
  for (const lift of lifts) {
    if (feedApplies) {
      const s = live?.get(lift.id);
      if (s?.kind === "lift" && s.status === "open") continue;
    }
    const top = liftTopElevation(lift);
    const band = top === null ? highest : bandFor(top, stops)!;
    const liftClass = liftWindClass(lift);
    const thresholdKmh = WIND_HOLD_GUST_KMH[liftClass];
    if (band.gustKmh > thresholdKmh) {
      out.set(lift.id, {
        liftId: lift.id,
        liftClass,
        band: band.point,
        gustKmh: band.gustKmh,
        thresholdKmh,
      });
    }
  }
  return out;
}

/** A stable string for a set of risks, to tell whether badges need redrawing. */
export const riskKey = (risks: ReadonlyMap<string, WindHoldRisk>) =>
  [...risks.keys()].sort().join(",");

const HOUR_MS = 60 * 60 * 1000;
const clockFormats = new Map<string, Intl.DateTimeFormat>();

/** Local midnight before `ms` and the one after it, in `timeZone`. */
export function localDay(ms: number, timeZone: string): { from: number; to: number } {
  let f = clockFormats.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      hourCycle: "h23",
    });
    clockFormats.set(timeZone, f);
  }
  const parts = f.formatToParts(ms);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const sinceMidnight = ((get("hour") % 24) * 3600 + get("minute") * 60 + get("second")) * 1000;
  const from = Math.floor((ms - sinceMidnight) / 1000) * 1000;
  return { from, to: from + 24 * HOUR_MS };
}

/**
 * Whether the wind layer opens on for the local day around `t`: on unless the highest weather point's sustained wind
 * stays under 25 km/h all day. Off with no wind data.
 */
export function windyDay(model: WindModel | null, t: number, timeZone: string): boolean {
  const top = model?.points[model.points.length - 1];
  if (!model || !top) return false;
  const { from, to } = localDay(t, timeZone);
  const peak = model.peakBetween(top.point, from, to);
  return peak !== null && peak.speedKmh >= LOW_WIND_KMH;
}
