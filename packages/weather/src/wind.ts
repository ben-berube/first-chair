import type { PointName } from "./points.ts";

/** One hour of Open-Meteo wind at 10 m: the value at `ts`, not an average over the hour before it. */
export type WindHour = {
  ts: Date | number | string;
  windSpeedKmh: number | null;
  windGustsKmh: number | null;
  /** Meteorological: the direction the wind blows from, clockwise from north. */
  windDirectionDeg: number | null;
};

export type WindPointInput = {
  point: PointName;
  elevationM: number;
  hours: readonly WindHour[];
};

/** Wind at one weather point at one moment. */
export type WindSample = {
  speedKmh: number;
  gustKmh: number;
  /** The direction the wind blows from, 0 to 360. */
  fromDeg: number;
};

export type WindStop = WindSample & { point: PointName; elevationM: number };

export type WindModel = {
  /** The weather points with any wind data, lowest first. */
  readonly points: readonly { point: PointName; elevationM: number }[];
  /** Wind at `point` at `t`, or null where the series has no wind. */
  at(point: PointName, t: Date | number): WindSample | null;
  /** Wind at every point that has it at `t`, lowest first. */
  profileAt(t: Date | number): WindStop[];
  /** The strongest sustained wind and gust at `point` in [from, to], from the hourly values and both ends. */
  peakBetween(
    point: PointName,
    from: Date | number,
    to: Date | number,
  ): { speedKmh: number; gustKmh: number } | null;
};

const toMs = (t: Date | number | string) =>
  typeof t === "number" ? t : typeof t === "string" ? Date.parse(t) : t.getTime();

const toRad = (deg: number) => (deg * Math.PI) / 180;

/** 0 to 360, never negative. */
export const normalizeDeg = (deg: number) => ((deg % 360) + 360) % 360;

/**
 * Velocity of the air, in the unit of `speed`: east and north components of where the wind is going, which is the
 * opposite of the meteorological direction it comes from.
 */
export function windVector(speed: number, fromDeg: number): { east: number; north: number } {
  const r = toRad(fromDeg);
  return { east: -speed * Math.sin(r), north: -speed * Math.cos(r) };
}

/** The meteorological direction of a velocity: where it blows from. */
export function fromDegOf(east: number, north: number): number {
  return normalizeDeg((Math.atan2(-east, -north) * 180) / Math.PI);
}

/** Sixteen-point compass name for a direction in degrees. */
export function compassPoint(deg: number): string {
  const names = [
    "N",
    "NNE",
    "NE",
    "ENE",
    "E",
    "ESE",
    "SE",
    "SSE",
    "S",
    "SSW",
    "SW",
    "WSW",
    "W",
    "WNW",
    "NW",
    "NNW",
  ];
  return names[Math.round(normalizeDeg(deg) / 22.5) % 16]!;
}

/**
 * Turns `a` toward `b` by fraction `f` the short way round, so a veer from 350° to 10° passes north rather than
 * south.
 */
export function lerpDeg(a: number, b: number, f: number): number {
  const delta = ((((b - a) % 360) + 540) % 360) - 180;
  return normalizeDeg(a + delta * f);
}

type Row = { ts: number; speed: number; gust: number; from: number };

class WindSeries {
  readonly rows: Row[];

  constructor(hours: readonly WindHour[]) {
    this.rows = hours
      .map((h) => ({
        ts: toMs(h.ts),
        speed: h.windSpeedKmh,
        gust: h.windGustsKmh,
        from: h.windDirectionDeg,
      }))
      .filter(
        (h): h is { ts: number; speed: number; gust: number | null; from: number } =>
          Number.isFinite(h.ts) && h.speed !== null && h.from !== null,
      )
      .map((h) => ({
        ts: h.ts,
        speed: Math.max(0, h.speed),
        gust: Math.max(h.speed, h.gust ?? h.speed),
        from: normalizeDeg(h.from),
      }))
      .sort((a, b) => a.ts - b.ts);
  }

  /** Linear in time between hours, held flat before the first and after the last. */
  at(t: number): WindSample | null {
    const { rows } = this;
    const first = rows[0];
    const last = rows[rows.length - 1];
    if (!first || !last) return null;
    if (t <= first.ts) return sample(first);
    if (t >= last.ts) return sample(last);
    let lo = 0;
    let hi = rows.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >>> 1;
      if (rows[mid]!.ts <= t) lo = mid;
      else hi = mid;
    }
    const a = rows[lo]!;
    const b = rows[hi]!;
    const f = b.ts > a.ts ? (t - a.ts) / (b.ts - a.ts) : 0;
    return {
      speedKmh: a.speed + (b.speed - a.speed) * f,
      gustKmh: a.gust + (b.gust - a.gust) * f,
      fromDeg: lerpDeg(a.from, b.from, f),
    };
  }
}

const sample = (r: Row): WindSample => ({ speedKmh: r.speed, gustKmh: r.gust, fromDeg: r.from });

/** Builds the wind model from hourly wind at each weather point. Hours missing speed or direction are skipped. */
export function createWindModel(inputs: readonly WindPointInput[]): WindModel {
  const sorted = [...inputs]
    .map((p) => ({ point: p.point, elevationM: p.elevationM, series: new WindSeries(p.hours) }))
    .filter((p) => p.series.rows.length > 0)
    .sort((a, b) => a.elevationM - b.elevationM);
  const byPoint = new Map(sorted.map((p) => [p.point, p.series]));

  return {
    points: sorted.map(({ point, elevationM }) => ({ point, elevationM })),
    at: (point, t) => byPoint.get(point)?.at(toMs(t)) ?? null,
    profileAt: (t) =>
      sorted.flatMap(({ point, elevationM, series }) => {
        const s = series.at(toMs(t));
        return s ? [{ point, elevationM, ...s }] : [];
      }),
    peakBetween(point, from, to) {
      const series = byPoint.get(point);
      if (!series) return null;
      const lo = toMs(from);
      const hi = toMs(to);
      const samples = [
        series.at(lo),
        series.at(hi),
        ...series.rows.filter((r) => r.ts >= lo && r.ts <= hi).map(sample),
      ].filter((s): s is WindSample => s !== null);
      if (samples.length === 0) return null;
      return {
        speedKmh: Math.max(...samples.map((s) => s.speedKmh)),
        gustKmh: Math.max(...samples.map((s) => s.gustKmh)),
      };
    },
  };
}

/** The band an elevation falls in: the weather point nearest it in elevation, so bands split halfway between points. */
export function bandFor<P extends { point: PointName; elevationM: number }>(
  elevationM: number,
  points: readonly P[],
): P | null {
  let best: P | null = null;
  for (const p of points) {
    if (!best || Math.abs(p.elevationM - elevationM) < Math.abs(best.elevationM - elevationM))
      best = p;
  }
  return best;
}
