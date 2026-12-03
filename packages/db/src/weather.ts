import { and, asc, eq, getTableColumns, gt, gte, inArray, isNull, lte, or, sql } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";

import type { Database } from "./client";
import {
  nwsHourly,
  snotelDaily,
  weatherAlert,
  weatherHourly,
  type NewNwsHourly,
  type NewSnotelDaily,
  type NewWeatherAlert,
  type NewWeatherHourly,
  type NwsHourly,
  type SnotelDaily,
  type WeatherAlert,
  type WeatherHourly,
} from "./schema";

/** Rows per INSERT, well under Postgres's 65,535 bind parameters at ~17 columns a row. */
const CHUNK = 1000;

/** `SET col = excluded.col` for every column except the identity and the conflict target. */
function excludedSet(table: PgTable, keep: readonly string[]) {
  const columns = getTableColumns(table);
  return Object.fromEntries(
    Object.entries(columns)
      .filter(([key]) => key !== "id" && !keep.includes(key))
      .map(([key, column]) => [key, sql.raw(`excluded."${column.name}"`)]),
  );
}

async function inChunks<T>(rows: readonly T[], write: (chunk: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += CHUNK) await write(rows.slice(i, i + CHUNK));
}

const HOURLY_COLUMNS = Object.entries(getTableColumns(weatherHourly)).filter(
  ([key]) => key !== "id",
);
const HOURLY_KEYS = new Set(["resortSlug", "point", "ts"]);

/**
 * Inserts or refreshes hourly rows on `(resort_slug, point, ts)` and returns the row count. The
 * weather job writes about 75,000 rows an hour, so the rows travel as one JSON parameter expanded by
 * `json_to_recordset` instead of eighteen bind parameters per row.
 */
export async function upsertWeatherHourly(
  db: Database,
  rows: readonly NewWeatherHourly[],
): Promise<number> {
  if (rows.length === 0) return 0;
  const fetchedAt = new Date();
  const payload = JSON.stringify(
    rows.map((row) => {
      const filled: Record<string, unknown> = {
        ...row,
        isForecast: row.isForecast ?? false,
        fetchedAt: row.fetchedAt ?? fetchedAt,
      };
      return Object.fromEntries(
        HOURLY_COLUMNS.map(([key, col]) => [col.name, filled[key] ?? null]),
      );
    }),
  );
  const ident = (name: string) => sql.identifier(name);
  const names = sql.join(
    HOURLY_COLUMNS.map(([, col]) => ident(col.name)),
    sql`, `,
  );
  const recordType = sql.join(
    HOURLY_COLUMNS.map(([, col]) => sql`${ident(col.name)} ${sql.raw(col.getSQLType())}`),
    sql`, `,
  );
  const updates = sql.join(
    HOURLY_COLUMNS.filter(([key]) => !HOURLY_KEYS.has(key)).map(
      ([, col]) => sql`${ident(col.name)} = excluded.${ident(col.name)}`,
    ),
    sql`, `,
  );
  await db.execute(sql`
    insert into ${weatherHourly} (${names})
    select ${names} from json_to_recordset(${payload}::json) as r(${recordType})
    on conflict (resort_slug, point, ts) do update set ${updates}
  `);
  return rows.length;
}

/** Every point's hours for a resort in `[from, to]`, ordered by point then time. */
export async function weatherSeries(
  db: Database,
  resortSlug: string,
  from: Date,
  to: Date,
): Promise<WeatherHourly[]> {
  return db
    .select()
    .from(weatherHourly)
    .where(
      and(
        eq(weatherHourly.resortSlug, resortSlug),
        gte(weatherHourly.ts, from),
        lte(weatherHourly.ts, to),
      ),
    )
    .orderBy(asc(weatherHourly.point), asc(weatherHourly.ts));
}

export async function upsertNwsHourly(
  db: Database,
  rows: readonly NewNwsHourly[],
): Promise<number> {
  const set = excludedSet(nwsHourly, ["resortSlug", "ts"]);
  await db.transaction((tx) =>
    inChunks(rows, (chunk) =>
      tx
        .insert(nwsHourly)
        .values(chunk)
        .onConflictDoUpdate({ target: [nwsHourly.resortSlug, nwsHourly.ts], set }),
    ),
  );
  return rows.length;
}

export async function nwsHourlySeries(
  db: Database,
  resortSlug: string,
  from: Date,
  to: Date,
): Promise<NwsHourly[]> {
  return db
    .select()
    .from(nwsHourly)
    .where(
      and(eq(nwsHourly.resortSlug, resortSlug), gte(nwsHourly.ts, from), lte(nwsHourly.ts, to)),
    )
    .orderBy(asc(nwsHourly.ts));
}

/** Swaps a resort's alerts for the ones NWS lists as active now, in one transaction. */
export async function replaceWeatherAlerts(
  db: Database,
  resortSlug: string,
  rows: readonly NewWeatherAlert[],
): Promise<number> {
  await db.transaction(async (tx) => {
    await tx.delete(weatherAlert).where(eq(weatherAlert.resortSlug, resortSlug));
    if (rows.length) await tx.insert(weatherAlert).values([...rows]);
  });
  return rows.length;
}

/** A resort's stored alerts that have not expired or ended by `now`, oldest issue first. */
export async function activeWeatherAlerts(
  db: Database,
  resortSlug: string,
  now: Date,
): Promise<WeatherAlert[]> {
  return db
    .select()
    .from(weatherAlert)
    .where(
      and(
        eq(weatherAlert.resortSlug, resortSlug),
        or(isNull(weatherAlert.expiresAt), gt(weatherAlert.expiresAt, now)),
        or(isNull(weatherAlert.endsAt), gt(weatherAlert.endsAt, now)),
      ),
    )
    .orderBy(asc(weatherAlert.sentAt), asc(weatherAlert.id));
}

export async function upsertSnotelDaily(
  db: Database,
  rows: readonly NewSnotelDaily[],
): Promise<number> {
  const set = excludedSet(snotelDaily, ["stationId", "date"]);
  await db.transaction((tx) =>
    inChunks(rows, (chunk) =>
      tx
        .insert(snotelDaily)
        .values(chunk)
        .onConflictDoUpdate({ target: [snotelDaily.stationId, snotelDaily.date], set }),
    ),
  );
  return rows.length;
}

/** Daily observations for `stationIds` on or after `fromDate` (`YYYY-MM-DD`), by station then date. */
export async function snotelObservations(
  db: Database,
  stationIds: readonly string[],
  fromDate: string,
): Promise<SnotelDaily[]> {
  if (stationIds.length === 0) return [];
  return db
    .select()
    .from(snotelDaily)
    .where(and(inArray(snotelDaily.stationId, [...stationIds]), gte(snotelDaily.date, fromDate)))
    .orderBy(asc(snotelDaily.stationId), asc(snotelDaily.date));
}
