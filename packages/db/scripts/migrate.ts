import { migrationUrl, runMigrations } from "../src/migrator";
import { loadLocalEnv } from "./load-env";

// --if-configured lets the Vercel build call this unconditionally and skip when no database is attached.
const ifConfigured = process.argv.includes("--if-configured");

loadLocalEnv();
const url = migrationUrl();

if (!url) {
  if (ifConfigured) {
    console.log("[db] DATABASE_URL not set, skipping migrations");
    process.exit(0);
  }
  console.error("[db] DATABASE_URL is not set. Add it to apps/web/.env.local or the environment.");
  process.exit(1);
}

try {
  await runMigrations(url);
  console.log(`[db] migrations applied to ${new URL(url).host}`);
} catch (error) {
  console.error("[db] migration failed:", error);
  process.exit(1);
}
