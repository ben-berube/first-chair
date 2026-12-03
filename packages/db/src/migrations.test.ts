import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { MIGRATIONS_FOLDER } from "./migrator";

type Journal = { dialect: string; entries: { idx: number; tag: string }[] };

describe("checked-in migrations", () => {
  const journal = JSON.parse(
    readFileSync(join(MIGRATIONS_FOLDER, "meta", "_journal.json"), "utf8"),
  ) as Journal;
  const sqlFiles = readdirSync(MIGRATIONS_FOLDER).filter((f) => f.endsWith(".sql"));

  it("are postgres migrations", () => {
    expect(journal.dialect).toBe("postgresql");
  });

  it("have exactly one SQL file per journal entry, in order", () => {
    expect(journal.entries.map((e) => e.idx)).toEqual(journal.entries.map((_, i) => i));
    expect(sqlFiles.sort()).toEqual(journal.entries.map((e) => `${e.tag}.sql`));
  });

  it("create every table in the spec", () => {
    const allSql = sqlFiles.map((f) => readFileSync(join(MIGRATIONS_FOLDER, f), "utf8")).join("\n");
    for (const table of [
      "lift_status_snapshot",
      "trail_status_snapshot",
      "snow_report_snapshot",
      "weather_hourly",
      "snotel_daily",
      "nws_hourly",
      "weather_alert",
      "cam_snapshot",
      "adapter_run",
    ]) {
      expect(allSql).toContain(`CREATE TABLE "${table}"`);
    }
  });
});
