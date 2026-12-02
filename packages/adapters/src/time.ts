const formats = new Map<string, Intl.DateTimeFormat>();

function wallClock(timezone: string, at: Date) {
  let format = formats.get(timezone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
      weekday: "long",
      hourCycle: "h23",
    });
    formats.set(timezone, format);
  }
  const parts = Object.fromEntries(format.formatToParts(at).map((p) => [p.type, p.value]));
  return {
    weekday: parts.weekday!,
    utcMs: Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour) % 24,
      Number(parts.minute),
      Number(parts.second),
    ),
  };
}

/** "Monday" through "Sunday" on the wall clock in `timezone` at `at`. */
export function localWeekday(timezone: string, at: Date): string {
  return wallClock(timezone, at).weekday;
}

const WALL_TIME = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/;

/**
 * Converts a wall-clock time with no offset, such as `"2026-12-01 05:00:00"` as resort feeds often
 * publish it, to an ISO instant in UTC, reading it in `timezone`. Throws on any other format so a
 * feed that changes its timestamps fails loudly.
 */
export function localTimeToIso(wall: string, timezone: string): string {
  const match = WALL_TIME.exec(wall.trim());
  if (!match) throw new Error(`unrecognized local time ${JSON.stringify(wall)}`);
  const [, y, mo, d, h, mi, s] = match;
  const asUtc = Date.UTC(
    Number(y),
    Number(mo) - 1,
    Number(d),
    Number(h),
    Number(mi),
    Number(s ?? 0),
  );
  const offsetAt = (ms: number) => wallClock(timezone, new Date(ms)).utcMs - ms;
  const guess = asUtc - offsetAt(asUtc);
  return new Date(asUtc - offsetAt(guess)).toISOString();
}
