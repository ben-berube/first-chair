import { ARCHIVE_INTERVAL_MINUTES, nearestFrameIndex } from "./archive";

const MINUTE_MS = 60_000;
/** The viewer's own scrub covers this much before the present. */
export const DAY_SCRUB_MS = 24 * 60 * MINUTE_MS;
export const DAY_SCRUB_STEP_MS = ARCHIVE_INTERVAL_MINUTES * MINUTE_MS;
/**
 * The timeline counts as in the past once `t` is this far before its present. Closer than one archive interval the
 * newest frame is no better than the live view.
 */
export const LIVE_SLACK_MS = ARCHIVE_INTERVAL_MINUTES * MINUTE_MS;

/**
 * The moment the viewer should show, to the minute, or null for the live view: the viewer's own scrub when it is
 * set, else the timeline's `t` once it is in the past.
 */
export function timelapseTarget(t: number, now: number, override: number | null): number | null {
  const target = override ?? (t < now - LIVE_SLACK_MS ? t : null);
  return target === null ? null : Math.round(target / MINUTE_MS) * MINUTE_MS;
}

export type TimelapseView =
  | { kind: "live" }
  | { kind: "frame"; index: number; target: number }
  /** In the past, but nothing archived within 30 minutes: night, an outage, or before the archive began. */
  | { kind: "miss"; target: number };

export function resolveTimelapse(times: readonly number[], target: number | null): TimelapseView {
  if (target === null) return { kind: "live" };
  const index = nearestFrameIndex(times, target);
  return index < 0 ? { kind: "miss", target } : { kind: "frame", index, target };
}

/** Frames worth decoding before they are asked for: a few behind, more ahead, since playback runs forward. */
export function neighbours(index: number, length: number, ahead = 12, behind = 4): number[] {
  const out: number[] = [];
  for (let i = index + 1; i <= Math.min(length - 1, index + ahead); i++) out.push(i);
  for (let i = index - 1; i >= Math.max(0, index - behind); i--) out.push(i);
  return out;
}
