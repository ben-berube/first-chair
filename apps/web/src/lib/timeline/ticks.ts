import type { TimelineRange } from "./store";

const HOUR_MS = 60 * 60 * 1000;

export type HourTick = {
  ms: number;
  /** 0–23 in the resort's time zone. */
  localHour: number;
};

export type DayLabel = {
  /** Where the label starts: local midnight, or the start of the range for the first, partial day. */
  ms: number;
  /** True at a local midnight, where a day boundary is drawn. */
  boundary: boolean;
  label: string;
};

const hourFormats = new Map<string, Intl.DateTimeFormat>();
const dayFormats = new Map<string, Intl.DateTimeFormat>();
const momentFormats = new Map<string, Intl.DateTimeFormat>();

function cached(
  map: Map<string, Intl.DateTimeFormat>,
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
) {
  let f = map.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone, ...options });
    map.set(timeZone, f);
  }
  return f;
}

function localHour(ms: number, timeZone: string): number {
  const f = cached(hourFormats, timeZone, { hour: "numeric", hourCycle: "h23" });
  return Number(f.formatToParts(ms).find((p) => p.type === "hour")?.value ?? 0) % 24;
}

/** "Sat 28" in the resort's time zone. */
export function dayLabel(ms: number, timeZone: string): string {
  const f = cached(dayFormats, timeZone, { weekday: "short", day: "numeric" });
  const parts = f.formatToParts(ms);
  const weekday = parts.find((p) => p.type === "weekday")?.value ?? "";
  const day = parts.find((p) => p.type === "day")?.value ?? "";
  return `${weekday} ${day}`;
}

/** "Sat, Nov 28, 3:00 PM MST" in the resort's time zone. */
export function formatMoment(ms: number, timeZone: string): string {
  return cached(momentFormats, timeZone, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(ms);
}

/** Every whole UTC hour in the range with its local hour, for tick marks. */
export function hourTicks(range: TimelineRange, timeZone: string): HourTick[] {
  const ticks: HourTick[] = [];
  for (let ms = Math.ceil(range.from / HOUR_MS) * HOUR_MS; ms <= range.to; ms += HOUR_MS) {
    ticks.push({ ms, localHour: localHour(ms, timeZone) });
  }
  return ticks;
}

/** Hours from the first label before a partial first day gets a label of its own. */
const MIN_PARTIAL_DAY_HOURS = 8;

/** A label at each local midnight, and one for the first day when enough of it is in range to fit. */
export function dayLabels(ticks: readonly HourTick[], timeZone: string): DayLabel[] {
  const labels: DayLabel[] = ticks
    .filter((t) => t.localHour === 0)
    .map((t) => ({ ms: t.ms, boundary: true, label: dayLabel(t.ms, timeZone) }));
  const first = ticks[0];
  if (first && first.localHour !== 0) {
    const next = labels[0];
    if (!next || (next.ms - first.ms) / HOUR_MS >= MIN_PARTIAL_DAY_HOURS) {
      labels.unshift({ ms: first.ms, boundary: false, label: dayLabel(first.ms, timeZone) });
    }
  }
  return labels;
}

/** Percent of the way through the range. */
export const rangePercent = (range: TimelineRange, ms: number) =>
  ((ms - range.from) / (range.to - range.from)) * 100;

/** The moment under `fraction` (0–1) of the track, snapped to the hour. */
export function timeAtFraction(range: TimelineRange, fraction: number): number {
  const f = Math.min(1, Math.max(0, fraction));
  const ms = range.from + f * (range.to - range.from);
  return Math.min(range.to, Math.max(range.from, Math.round(ms / HOUR_MS) * HOUR_MS));
}

/** The value at the hour nearest `t`, if there is one within an hour. Hours are oldest first. */
export function valueNear<T extends { ts: string }>(
  hours: readonly T[],
  t: number,
  value: (hour: T) => number | null,
): number | null {
  let best: T | undefined;
  let bestGap = HOUR_MS;
  for (const hour of hours) {
    const gap = Math.abs(Date.parse(hour.ts) - t);
    if (gap <= bestGap) {
      best = hour;
      bestGap = gap;
    }
  }
  return best ? value(best) : null;
}
