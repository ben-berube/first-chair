import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";

import * as schema from "./schema";

export type Database = PostgresJsDatabase<typeof schema> & { $client: postgres.Sql };

export class DatabaseNotConfiguredError extends Error {
  constructor() {
    super("DATABASE_URL is not set");
    this.name = "DatabaseNotConfiguredError";
  }
}

/**
 * `prepare: false` keeps queries compatible with Neon's pooled (PgBouncer, transaction mode)
 * connection string, which is what Vercel functions should use.
 */
export function createDb(url: string, options: { max?: number } = {}): Database {
  const client = postgres(url, { prepare: false, max: options.max ?? 5 });
  return drizzle(client, { schema });
}

let cached: Database | undefined;

export function isDatabaseConfigured(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return Boolean(env.DATABASE_URL);
}

/** Process-wide client built from `DATABASE_URL`. Throws `DatabaseNotConfiguredError` when unset. */
export function getDb(): Database {
  if (cached) return cached;
  const url = process.env.DATABASE_URL;
  if (!url) throw new DatabaseNotConfiguredError();
  cached = createDb(url);
  return cached;
}
