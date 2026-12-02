/** Resort local time. Polls are frequent and staleness counts between these hours. */
export const OPERATING_HOURS = { startHour: 6, endHour: 18 } as const;
export const POLL_INTERVAL_MINUTES = { operating: 10, offHours: 60 } as const;
export const STALE_AFTER_MINUTES = 30;
/** Scheduled ticks land a little early or late, so "due" allows this much slack. */
export const DUE_TOLERANCE_MS = 2 * 60_000;

const MINUTE = 60_000;
const hourFormats = new Map<string, Intl.DateTimeFormat>();

/** The hour (0 to 23) on the wall clock in `timezone` at `at`. */
export function localHour(timezone: string, at: Date): number {
  let format = hourFormats.get(timezone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      hour: "numeric",
      hourCycle: "h23",
    });
    hourFormats.set(timezone, format);
  }
  const hour = format.formatToParts(at).find((part) => part.type === "hour")?.value;
  return Number(hour) % 24;
}

/** 06:00 up to (not including) 18:00 resort local time. */
export function isOperatingHours(timezone: string, at: Date): boolean {
  const hour = localHour(timezone, at);
  return hour >= OPERATING_HOURS.startHour && hour < OPERATING_HOURS.endHour;
}

export function pollIntervalMinutes(timezone: string, at: Date): number {
  return isOperatingHours(timezone, at)
    ? POLL_INTERVAL_MINUTES.operating
    : POLL_INTERVAL_MINUTES.offHours;
}

/**
 * Whether an adapter should run on this tick: every 10 minutes during operating hours, hourly
 * otherwise, counted from its last attempt whether that succeeded or not, so a broken feed is not
 * hammered. With no previous attempt it is always due.
 */
export function isDue(input: { timezone: string; now: Date; lastRunAt: Date | null }): boolean {
  if (!input.lastRunAt) return true;
  const interval = pollIntervalMinutes(input.timezone, input.now) * MINUTE;
  return input.now.getTime() - input.lastRunAt.getTime() >= interval - DUE_TOLERANCE_MS;
}

/**
 * Data is stale when it is more than 30 minutes old during operating hours. Outside them nothing is
 * stale: resorts don't update overnight. During them, having no observation at all counts as stale.
 */
export function isStale(input: { timezone: string; now: Date; observedAt: Date | null }): boolean {
  if (!isOperatingHours(input.timezone, input.now)) return false;
  if (!input.observedAt) return true;
  return input.now.getTime() - input.observedAt.getTime() > STALE_AFTER_MINUTES * MINUTE;
}
