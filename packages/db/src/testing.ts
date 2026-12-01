import { randomBytes } from "node:crypto";

import postgres from "postgres";

import { runMigrations } from "./migrator";

export type TestDatabase = { url: string; drop: () => Promise<void> };

/**
 * Creates an empty database next to the one in `adminUrl`, applies every migration, and returns its
 * URL. Each call proves migrations apply cleanly from scratch. The role in `adminUrl` needs CREATEDB.
 */
export async function createMigratedTestDatabase(adminUrl: string): Promise<TestDatabase> {
  const name = `firstchair_test_${Date.now()}_${randomBytes(3).toString("hex")}`;
  const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database "${name}"`);

  const url = new URL(adminUrl);
  url.pathname = `/${name}`;

  const drop = async () => {
    await admin.unsafe(`drop database if exists "${name}" with (force)`);
    await admin.end();
  };

  try {
    await runMigrations(url.toString());
  } catch (error) {
    await drop();
    throw error;
  }
  return { url: url.toString(), drop };
}
