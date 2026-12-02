import {
  isStale,
  type Coverage,
  type LiftStatus,
  type ResortAdapter,
  type SnowReport,
  type TrailStatus,
} from "@firstchair/adapters";
import { latestStatusSnapshots, type Database } from "@firstchair/db";
import type { Resort } from "@firstchair/resorts";

import { liftFromRow, snowFromRow, trailFromRow } from "./snapshots";

/** Vercel's CDN holds each resort's answer for 60 seconds; browsers always revalidate. */
export const STATUS_CACHE_CONTROL = "public, max-age=0, s-maxage=60";

/** `GET /api/resorts/[slug]/status`. Every resort answers with this shape, wired or not. */
export type ResortStatusResponse = {
  resortSlug: string;
  /** `none` until the resort has an adapter; lists are then empty and nothing is ever stale. */
  coverage: Coverage;
  lifts: LiftStatus[];
  trails: TrailStatus[];
  snow: SnowReport | null;
  /** Newest time the resort says any of this was true. Null with no data. */
  observedAt: string | null;
  /** When we last fetched it. Null with no data. */
  fetchedAt: string | null;
  /** Older than 30 minutes, or missing, during the resort's operating hours. */
  stale: boolean;
};

const newest = (dates: Date[]) =>
  dates.length ? new Date(Math.max(...dates.map((d) => d.getTime()))) : null;

export async function getResortStatus(input: {
  resort: Resort;
  adapter: ResortAdapter;
  db: Database | null;
  now: Date;
}): Promise<ResortStatusResponse> {
  const { resort, adapter, db, now } = input;
  const empty: ResortStatusResponse = {
    resortSlug: resort.slug,
    coverage: adapter.coverage,
    lifts: [],
    trails: [],
    snow: null,
    observedAt: null,
    fetchedAt: null,
    stale: false,
  };
  if (adapter.coverage === "none") return empty;
  if (!db)
    return { ...empty, stale: isStale({ timezone: resort.timezone, now, observedAt: null }) };

  const { lifts, trails, snow } = await latestStatusSnapshots(db, resort.slug);
  const rows = [...lifts, ...trails, ...(snow ? [snow] : [])];
  const observedAt = newest(rows.map((r) => r.observedAt));
  const fetchedAt = newest(rows.map((r) => r.fetchedAt));

  return {
    ...empty,
    lifts: lifts.map(liftFromRow),
    trails: trails.map(trailFromRow),
    snow: snow ? snowFromRow(snow) : null,
    observedAt: observedAt?.toISOString() ?? null,
    fetchedAt: fetchedAt?.toISOString() ?? null,
    stale: isStale({ timezone: resort.timezone, now, observedAt }),
  };
}
