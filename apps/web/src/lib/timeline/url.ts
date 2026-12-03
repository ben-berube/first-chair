export const TIME_PARAM = "t";

/** The moment in `?t=`, as epoch milliseconds, or null when absent or not a date. */
export function parseTimeParam(search: string): number | null {
  const raw = new URLSearchParams(search).get(TIME_PARAM)?.trim();
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

/** ISO 8601 to the minute in UTC, e.g. `2026-11-28T15:00Z`. */
export function formatTimeParam(ms: number): string {
  return `${new Date(Math.floor(ms / 60_000) * 60_000).toISOString().slice(0, 16)}Z`;
}

/** `search` with `?t=` set to `ms`, or removed for null, leaving every other param alone. */
export function writeTimeParam(search: string, ms: number | null): string {
  const params = new URLSearchParams(search);
  if (ms === null) params.delete(TIME_PARAM);
  else params.set(TIME_PARAM, formatTimeParam(ms));
  const out = params
    .toString()
    .replaceAll("%2C", ",")
    .replaceAll("%2F", "/")
    .replaceAll("%3A", ":");
  return out ? `?${out}` : "";
}
