import type { LiftStatusValue, TrailStatusValue } from "@firstchair/adapters";
import { isStale } from "@firstchair/adapters/schedule";

import type { ResortStatusResponse } from "./read";
import type { FeatureLink, LiveLift } from "./snapshots";

export type LiftLiveStatus = { kind: "lift"; status: LiftStatusValue };
export type RunLiveStatus = { kind: "run"; status: TrailStatusValue; groomed: boolean };
export type FeatureLiveStatus = LiftLiveStatus | RunLiveStatus;

/** One resort's live status keyed by OpenSkiData feature id, which is how the map draws it. */
export type LiveStatusIndex = {
  slug: string;
  byFeature: ReadonlyMap<string, FeatureLiveStatus>;
};

const linkedIds = (item: FeatureLink): string[] =>
  item.featureIds ?? (item.featureId ? [item.featureId] : []);

/** Every mapped segment of a feed item gets its status; items that matched nothing are left out. */
export function indexByFeature(status: ResortStatusResponse): LiveStatusIndex {
  const byFeature = new Map<string, FeatureLiveStatus>();
  for (const lift of status.lifts) {
    for (const id of linkedIds(lift)) byFeature.set(id, { kind: "lift", status: lift.status });
  }
  for (const trail of status.trails) {
    const groomed =
      trail.status === "groomed" || (trail.status === "open" && trail.groomed === true);
    for (const id of linkedIds(trail)) {
      byFeature.set(id, { kind: "run", status: trail.status, groomed });
    }
  }
  return { slug: status.resortSlug, byFeature };
}

export type Tally = { open: number; total: number };

/** What the HUD strip shows. Any value the feed doesn't give is null, never zero. */
export type OpenTerrain = {
  lifts: Tally | null;
  trails: Tally | null;
  openAcres: number | null;
  new24hCm: number | null;
  baseDepthCm: number | null;
};

const reported = (open: number | undefined, total: number | undefined): Tally | null =>
  open !== undefined && total !== undefined ? { open, total } : null;

/** Counts come from the item lists when the feed has them, else from the resort's own snow report totals. */
export function openTerrain(status: ResortStatusResponse): OpenTerrain {
  const snow = status.snow;
  return {
    lifts: status.lifts.length
      ? {
          open: status.lifts.filter((l) => l.status === "open").length,
          total: status.lifts.length,
        }
      : reported(snow?.openLifts, snow?.totalLifts),
    trails: status.trails.length
      ? {
          open: status.trails.filter((t) => t.status === "open" || t.status === "groomed").length,
          total: status.trails.length,
        }
      : reported(snow?.openTrails, snow?.totalTrails),
    openAcres: snow?.openAcres ?? null,
    new24hCm: snow?.new24h ?? null,
    baseDepthCm: snow?.baseDepth ?? null,
  };
}

export type Freshness =
  /** The resort has no adapter: there is no status to show. */
  | { kind: "none" }
  | { kind: "fresh"; ageMinutes: number }
  /** Over 30 minutes old, or missing, during operating hours. */
  | { kind: "stale"; ageMinutes: number | null }
  /** An adapter with no observation yet, outside operating hours. */
  | { kind: "waiting" };

const MINUTE_MS = 60_000;

/**
 * Rechecked against the browser clock so a tab left open turns stale on its own. The server's flag still counts,
 * so a skewed client clock can't make a stale feed look fresh.
 */
export function freshness(status: ResortStatusResponse, timezone: string, now: Date): Freshness {
  if (status.coverage === "none") return { kind: "none" };
  const observedAt = status.observedAt ? new Date(status.observedAt) : null;
  const ageMinutes = observedAt
    ? Math.max(0, Math.floor((now.getTime() - observedAt.getTime()) / MINUTE_MS))
    : null;
  if (status.stale || isStale({ timezone, now, observedAt })) return { kind: "stale", ageMinutes };
  return ageMinutes === null ? { kind: "waiting" } : { kind: "fresh", ageMinutes };
}

/** "just now", "4 min ago", "3 h ago", "2 d ago". */
export function formatAge(minutes: number): string {
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return `${Math.floor(minutes / (24 * 60))} d ago`;
}

export const LIFT_STATUS_ORDER: readonly LiftStatusValue[] = [
  "open",
  "hold",
  "scheduled",
  "closed",
  "unknown",
];

export const LIFT_STATUS_LABEL: Record<LiftStatusValue, string> = {
  open: "Open",
  hold: "On hold",
  scheduled: "Scheduled",
  closed: "Closed",
  unknown: "Unknown",
};

export const TRAIL_STATUS_LABEL: Record<TrailStatusValue, string> = {
  open: "Open",
  groomed: "Groomed",
  closed: "Closed",
  unknown: "Unknown",
};

export type LiftGroup = { status: LiftStatusValue; lifts: LiveLift[] };

/** Feed lifts grouped by status in panel order, each group by name. Empty groups are left out. */
export function groupLifts(lifts: readonly LiveLift[]): LiftGroup[] {
  return LIFT_STATUS_ORDER.map((status) => ({
    status,
    lifts: lifts
      .filter((l) => l.status === status)
      .sort((a, b) => a.name.localeCompare(b.name, "en")),
  })).filter((g) => g.lifts.length > 0);
}
