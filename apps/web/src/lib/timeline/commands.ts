import { TIMELINE_SPEEDS, type TimelineSpeed, type TimelineStore } from "./store";

export type CommandResult = { ok: true; t: string } | { ok: false; error: string };

function parseIso(iso: string, name: string): number | string {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : `${name} is not an ISO 8601 time: ${iso}`;
}

/** The offered speed closest to `speed`, so a caller asking for 10x gets 12x. */
export function nearestSpeed(speed: number): TimelineSpeed {
  return TIMELINE_SPEEDS.reduce((best, s) =>
    Math.abs(s - speed) < Math.abs(best - speed) ? s : best,
  );
}

/** Jarvis's `set_time`: moves the scrubber to `iso`, clamped into the timeline's window. */
export function setTimelineTime(store: TimelineStore, { iso }: { iso: string }): CommandResult {
  const ms = parseIso(iso, "iso");
  if (typeof ms === "string") return { ok: false, error: ms };
  store.pause("api");
  store.setTime(ms, "api");
  return { ok: true, t: store.getState().t.toISOString() };
}

/** Jarvis's `play_timeline`: plays from `fromIso` to `toIso` at the offered speed nearest `speed`. */
export function playTimeline(
  store: TimelineStore,
  { fromIso, toIso, speed = 4 }: { fromIso?: string; toIso?: string; speed?: number },
): CommandResult {
  const from = fromIso === undefined ? undefined : parseIso(fromIso, "fromIso");
  const to = toIso === undefined ? undefined : parseIso(toIso, "toIso");
  if (typeof from === "string") return { ok: false, error: from };
  if (typeof to === "string") return { ok: false, error: to };
  if (from !== undefined && to !== undefined && to <= from) {
    return { ok: false, error: "toIso must be after fromIso" };
  }
  const range = store.getState().range;
  if ((to ?? range.to) < range.from || (from ?? range.from) > range.to) {
    return {
      ok: false,
      error: "that span is outside the timeline's 7 days back and 72 hours forward",
    };
  }
  store.play({ from, to, speed: nearestSpeed(speed) });
  return { ok: true, t: store.getState().t.toISOString() };
}
