import {
  isStale,
  type LiftStatus,
  type SnowReport,
  type StatusResult,
  type TrailStatus,
} from "@firstchair/adapters";
import type {
  LiftStatusSnapshot,
  NewStatusSnapshots,
  SnowReportSnapshot,
  TrailStatusSnapshot,
} from "@firstchair/db";
import type { FeatureMatch, StatusMatches } from "@firstchair/geo";

const featureColumns = (matches: readonly FeatureMatch[] | undefined) => {
  const bySource = new Map(matches?.map((m) => [m.sourceId, m]));
  return (sourceId: string) => {
    if (!matches) return { featureId: null, featureIds: null };
    const m = bySource.get(sourceId);
    return { featureId: m?.featureId ?? null, featureIds: m?.featureIds ?? [] };
  };
};

/**
 * Rows for one adapter fetch. Every row shares `fetchedAt`, which is how readers find the batch.
 * Without `matches` (no geo build loaded) the feature columns stay null rather than empty.
 */
export function toSnapshotRows(
  result: StatusResult,
  {
    fetchedAt,
    timezone,
    matches,
  }: { fetchedAt: Date; timezone: string; matches?: StatusMatches | null },
): NewStatusSnapshots {
  const liftFeature = featureColumns(matches?.lifts);
  const trailFeature = featureColumns(matches?.trails);
  const observation = (observedAt: string) => {
    const at = new Date(observedAt);
    return {
      observedAt: at,
      fetchedAt,
      stale: isStale({ timezone, now: fetchedAt, observedAt: at }),
    };
  };
  const { snow } = result;
  return {
    lifts: result.lifts.map((lift) => ({
      resortSlug: lift.resortSlug,
      sourceId: lift.sourceId,
      name: lift.name,
      status: lift.status,
      raw: lift.raw ?? null,
      zone: lift.zone ?? null,
      waitMinutes: lift.waitMinutes ?? null,
      hours: lift.hours ?? null,
      ...liftFeature(lift.sourceId),
      ...observation(lift.observedAt),
    })),
    trails: result.trails.map((trail) => ({
      resortSlug: trail.resortSlug,
      sourceId: trail.sourceId,
      name: trail.name,
      status: trail.status,
      raw: trail.raw ?? null,
      zone: trail.zone ?? null,
      difficulty: trail.difficulty ?? null,
      groomed: trail.groomed ?? null,
      ...trailFeature(trail.sourceId),
      ...observation(trail.observedAt),
    })),
    snow: snow
      ? {
          resortSlug: snow.resortSlug,
          new24hCm: snow.new24h ?? null,
          new48hCm: snow.new48h ?? null,
          new7dCm: snow.new7d ?? null,
          baseDepthCm: snow.baseDepth ?? null,
          seasonTotalCm: snow.seasonTotal ?? null,
          surface: snow.surface ?? null,
          openTrails: snow.openTrails ?? null,
          totalTrails: snow.totalTrails ?? null,
          openLifts: snow.openLifts ?? null,
          totalLifts: snow.totalLifts ?? null,
          openAcres: snow.openAcres ?? null,
          ...observation(snow.observedAt),
        }
      : null,
  };
}

/** Drops null columns so the API returns the same shape adapters produce. */
function defined<T extends Record<string, unknown>>(
  value: T,
): { [K in keyof T]: Exclude<T[K], null> } {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null)) as {
    [K in keyof T]: Exclude<T[K], null>;
  };
}

/**
 * The OpenSkiData features a feed item was matched to. Both are absent when no geo build was loaded at fetch
 * time; `featureIds` is empty and `featureId` absent when the name matched nothing.
 */
export type FeatureLink = { featureId?: string; featureIds?: string[] };
export type LiveLift = LiftStatus & FeatureLink;
export type LiveTrail = TrailStatus & FeatureLink;

export function liftFromRow(row: LiftStatusSnapshot): LiveLift {
  return defined({
    resortSlug: row.resortSlug,
    sourceId: row.sourceId,
    name: row.name,
    status: row.status,
    raw: row.raw,
    zone: row.zone,
    waitMinutes: row.waitMinutes,
    hours: row.hours,
    featureId: row.featureId,
    featureIds: row.featureIds,
    observedAt: row.observedAt.toISOString(),
  });
}

export function trailFromRow(row: TrailStatusSnapshot): LiveTrail {
  return defined({
    resortSlug: row.resortSlug,
    sourceId: row.sourceId,
    name: row.name,
    status: row.status,
    raw: row.raw,
    zone: row.zone,
    difficulty: row.difficulty,
    groomed: row.groomed,
    featureId: row.featureId,
    featureIds: row.featureIds,
    observedAt: row.observedAt.toISOString(),
  });
}

export function snowFromRow(row: SnowReportSnapshot): SnowReport {
  return defined({
    resortSlug: row.resortSlug,
    new24h: row.new24hCm,
    new48h: row.new48hCm,
    new7d: row.new7dCm,
    baseDepth: row.baseDepthCm,
    seasonTotal: row.seasonTotalCm,
    surface: row.surface,
    openTrails: row.openTrails,
    totalTrails: row.totalTrails,
    openLifts: row.openLifts,
    totalLifts: row.totalLifts,
    openAcres: row.openAcres,
    observedAt: row.observedAt.toISOString(),
  });
}
