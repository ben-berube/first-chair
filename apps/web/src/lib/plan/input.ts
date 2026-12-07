import { overridesFor } from "@firstchair/adapters";
import {
  assignFeatureIds,
  featureIndex,
  matchStatus,
  type FeatureIndex,
  type FeatureMatch,
} from "@firstchair/geo";
import {
  buildResortGraph,
  type PlannerLift,
  type PlannerRun,
  type PlannerStatus,
  type ResortContext,
  type ResortGraph,
  type WeatherPointInput,
} from "@firstchair/planner";
import type { Resort } from "@firstchair/resorts";

import { normalizeLift, normalizeRun } from "@/lib/map/resort-features";
import type { GeoLayerData } from "@/lib/map/resort-geo";
import type { ResortStatusResponse } from "@/lib/status/read";
import type { FeatureLink } from "@/lib/status/snapshots";
import type { ResortWeatherResponse } from "@/lib/weather/read";

export function plannerResort(resort: Resort): ResortContext {
  const [lng, lat] = resort.center;
  return {
    slug: resort.slug,
    lat,
    lng,
    timezone: resort.timezone,
    base: resort.weatherPoints.base,
  };
}

/** A resort's runs and lifts ready to plan on, with the lift-run graph and the index the feed is matched against. */
export type PlannerGeometry = {
  runs: PlannerRun[];
  lifts: PlannerLift[];
  graph: ResortGraph;
  index: FeatureIndex;
};

/** Same feature ids as the map draws, so the plan's highlights land on the right lines. */
export function plannerGeometry(
  resort: Resort,
  files: { runs: GeoLayerData<"runs">; lifts: GeoLayerData<"lifts"> },
): PlannerGeometry {
  const runIds = assignFeatureIds(files.runs.features.map((f) => f.properties));
  const liftIds = assignFeatureIds(files.lifts.features.map((f) => f.properties));
  const runs: PlannerRun[] = [];
  files.runs.features.forEach((f, i) => {
    const run = normalizeRun(f, runIds[i]!);
    if (!run) return;
    runs.push({
      id: run.id,
      name: run.name,
      difficulty: run.difficulty,
      lines: run.lines,
      isArea: f.geometry.type === "Polygon" || f.geometry.type === "MultiPolygon",
      elevationProfile: f.properties.elevationProfile ?? null,
      lengthM: run.lengthM,
      avgPitchDeg: run.avgPitchDeg,
      grooming: run.grooming,
      gladed: run.gladed,
    });
  });
  const lifts: PlannerLift[] = [];
  files.lifts.features.forEach((f, i) => {
    const lift = normalizeLift(f, liftIds[i]!);
    if (!lift) return;
    lifts.push({
      id: lift.id,
      name: lift.name,
      stations: lift.stations,
      lines: lift.lines,
      durationS: lift.durationS,
      lengthM: lift.lengthM,
    });
  });
  return {
    runs,
    lifts,
    graph: buildResortGraph(plannerResort(resort), runs, lifts),
    index: featureIndex(files),
  };
}

const geometries = new WeakMap<object, PlannerGeometry>();

/**
 * Converted once per geo build: the loader hands back the same collection for a resort until a new build is loaded,
 * so a warm server builds each resort's graph once.
 */
export function cachedPlannerGeometry(
  resort: Resort,
  files: { runs: GeoLayerData<"runs">; lifts: GeoLayerData<"lifts"> },
): PlannerGeometry {
  let g = geometries.get(files.runs);
  if (!g) {
    g = plannerGeometry(resort, files);
    geometries.set(files.runs, g);
  }
  return g;
}

const linkedIds = (item: FeatureLink): string[] =>
  item.featureIds ?? (item.featureId ? [item.featureId] : []);

/**
 * Live status keyed by feature id. Items the cron stored with feature ids use them; the rest are matched by name
 * here, the way the cron would have with the geo build loaded.
 */
export function plannerStatus(status: ResortStatusResponse, index: FeatureIndex): PlannerStatus {
  const unlinked = {
    lifts: status.lifts.filter((l) => linkedIds(l).length === 0),
    trails: status.trails.filter((t) => linkedIds(t).length === 0),
  };
  const matched =
    unlinked.lifts.length || unlinked.trails.length
      ? matchStatus(unlinked, index, overridesFor(status.resortSlug))
      : { lifts: [], trails: [] };
  const idsBySource = (matches: readonly FeatureMatch[]) =>
    new Map(matches.map((m) => [m.sourceId, m.featureIds]));
  const liftIds = idsBySource(matched.lifts);
  const trailIds = idsBySource(matched.trails);

  const lifts: Record<string, PlannerStatus["lifts"][string]> = {};
  for (const lift of status.lifts) {
    const ids = linkedIds(lift);
    for (const id of ids.length ? ids : (liftIds.get(lift.sourceId) ?? [])) lifts[id] = lift.status;
  }
  const runs: Record<string, PlannerStatus["runs"][string]> = {};
  for (const trail of status.trails) {
    const ids = linkedIds(trail);
    const groomed =
      trail.status === "groomed" || (trail.status === "open" && trail.groomed === true);
    for (const id of ids.length ? ids : (trailIds.get(trail.sourceId) ?? []))
      runs[id] = { status: trail.status, groomed };
  }
  return { lifts, runs };
}

export function plannerWeather(weather: ResortWeatherResponse): WeatherPointInput[] {
  return weather.points
    .filter((p) => p.hourly.length > 0)
    .map((p) => ({
      point: p.point,
      elevationM: p.elevationM,
      hours: p.hourly.map((h) => ({
        ts: h.ts,
        snowfallCm: h.snowfallCm,
        temperatureC: h.temperatureC,
        windSpeedKmh: h.windSpeedKmh,
        windGustsKmh: h.windGustsKmh,
        windDirectionDeg: h.windDirectionDeg,
        cloudCoverPct: h.cloudCoverPct,
        weatherCode: h.weatherCode,
      })),
    }));
}
