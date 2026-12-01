import { existsSync } from "node:fs";
import { resolve } from "node:path";

/** Local dev keeps secrets in apps/web/.env.local (see .env.example). Real env vars win. */
const ENV_FILES = ["../../apps/web/.env.local", ".env.local", ".env"];

export function loadLocalEnv(cwd: string = process.cwd()): void {
  for (const file of ENV_FILES) {
    const path = resolve(cwd, file);
    if (existsSync(path)) process.loadEnvFile(path);
  }
}
