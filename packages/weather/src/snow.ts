import type { PointName } from "./points.ts";

const HOUR_MS = 60 * 60 * 1000;

/** The accumulation window: snow that fell in the 7 days before `t`. */
export const SNOW_WINDOW_HOURS = 168;

/** One hour of Open-Meteo snowfall: centimeters that fell in the hour ending at `ts`. */
export type SnowfallHour = { ts: Date | number | string; snowfallCm: number | null };

export type SnowPointInput = {
  point: PointName;
  elevationM: number;
  hours: readonly SnowfallHour[];
};

/** Modeled accumulation at one elevation. */
export type DepthStop = { elevationM: number; depthCm: number };

export type SnowModel = {
  /** The weather points, lowest first. */
  readonly points: readonly { point: PointName; elevationM: number }[];
  /** Centimeters that fell at `point` between `from` and `to`, counting partial hours pro rata. */
  snowfallBetween(point: PointName, from: Date | number, to: Date | number): number;
  /** Snowfall at `point` over the 7 days before `t`. */
  accumulationAt(point: PointName, t: Date | number): number;
  /** Accumulation at every weather point at `t`, lowest first. */
  profileAt(t: Date | number): DepthStop[];
  /**
   * Modeled accumulation in centimeters at `elevationM` and time `t`: the trailing 7-day snowfall at each weather
   * point, interpolated linearly by elevation between them and held flat above the summit and below the base.
   */
  depthAt(elevationM: number, t: Date | number): number;
};

const toMs = (t: Date | number | string) =>
  typeof t === "number" ? t : typeof t === "string" ? Date.parse(t) : t.getTime();

/** Linear in elevation between stops sorted lowest first, flat beyond the ends. Zero with no stops. */
export function interpolateByElevation(stops: readonly DepthStop[], elevationM: number): number {
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (!first || !last) return 0;
  if (elevationM <= first.elevationM) return first.depthCm;
  if (elevationM >= last.elevationM) return last.depthCm;
  for (let i = 1; i < stops.length; i++) {
    const hi = stops[i]!;
    if (elevationM > hi.elevationM) continue;
    const lo = stops[i - 1]!;
    const span = hi.elevationM - lo.elevationM;
    return span > 0
      ? lo.depthCm + ((hi.depthCm - lo.depthCm) * (elevationM - lo.elevationM)) / span
      : hi.depthCm;
  }
  return last.depthCm;
}

/**
 * Cumulative snowfall at one point as a continuous function of time. Each hour's amount is spread evenly over the
 * hour it fell in, so the total grows smoothly under a playing timeline instead of jumping on the hour.
 */
class CumulativeSnowfall {
  private readonly ends: Float64Array;
  /** prefix[i] is the snow that fell in the first i hours. */
  private readonly prefix: Float64Array;
  private readonly amounts: Float64Array;

  constructor(hours: readonly SnowfallHour[]) {
    const sorted = hours
      .map((h) => ({ end: toMs(h.ts), cm: Math.max(0, h.snowfallCm ?? 0) }))
      .filter((h) => Number.isFinite(h.end))
      .sort((a, b) => a.end - b.end);
    this.ends = Float64Array.from(sorted, (h) => h.end);
    this.amounts = Float64Array.from(sorted, (h) => h.cm);
    this.prefix = new Float64Array(sorted.length + 1);
    for (let i = 0; i < sorted.length; i++) this.prefix[i + 1] = this.prefix[i]! + sorted[i]!.cm;
  }

  /** Snow that fell up to `t`. Hours before the first row count as zero. */
  at(t: number): number {
    const { ends, prefix, amounts } = this;
    // The number of hours that ended at or before t.
    let lo = 0;
    let hi = ends.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (ends[mid]! <= t) lo = mid + 1;
      else hi = mid;
    }
    let total = prefix[lo]!;
    if (lo < ends.length) {
      const start = ends[lo]! - HOUR_MS;
      if (t > start) total += (amounts[lo]! * (t - start)) / HOUR_MS;
    }
    return total;
  }
}

/** Builds the accumulation model from hourly snowfall at each weather point. */
export function createSnowModel(inputs: readonly SnowPointInput[]): SnowModel {
  const sorted = [...inputs].sort((a, b) => a.elevationM - b.elevationM);
  const series = new Map(sorted.map((p) => [p.point, new CumulativeSnowfall(p.hours)]));
  const windowMs = SNOW_WINDOW_HOURS * HOUR_MS;

  const snowfallBetween = (point: PointName, from: Date | number, to: Date | number) => {
    const s = series.get(point);
    if (!s) return 0;
    return Math.max(0, s.at(toMs(to)) - s.at(toMs(from)));
  };
  const accumulationAt = (point: PointName, t: Date | number) =>
    snowfallBetween(point, toMs(t) - windowMs, t);
  const profileAt = (t: Date | number): DepthStop[] =>
    sorted.map((p) => ({ elevationM: p.elevationM, depthCm: accumulationAt(p.point, t) }));

  return {
    points: sorted.map(({ point, elevationM }) => ({ point, elevationM })),
    snowfallBetween,
    accumulationAt,
    profileAt,
    depthAt: (elevationM, t) => interpolateByElevation(profileAt(t), elevationM),
  };
}
