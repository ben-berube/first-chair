import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import {
  adapterRun,
  camSnapshot,
  liftStatusSnapshot,
  snotelDaily,
  snowReportSnapshot,
  trailStatusSnapshot,
  weatherHourly,
} from "./schema";

function indexes(table: PgTable) {
  return getTableConfig(table).indexes.map((i) => ({
    unique: i.config.unique,
    columns: i.config.columns.map((c) => ("name" in c ? c.name : "<expr>")),
  }));
}

describe("schema", () => {
  it.each([
    [liftStatusSnapshot, "lift_status_snapshot"],
    [trailStatusSnapshot, "trail_status_snapshot"],
    [snowReportSnapshot, "snow_report_snapshot"],
  ])("%#: append-only snapshot %s is indexed on (resort_slug, observed_at)", (table, name) => {
    expect(getTableConfig(table).name).toBe(name);
    expect(indexes(table)).toContainEqual({
      unique: false,
      columns: ["resort_slug", "observed_at"],
    });
    expect(indexes(table).some((i) => i.unique)).toBe(false);
  });

  it.each([liftStatusSnapshot, trailStatusSnapshot, snowReportSnapshot])(
    "%#: snapshots are indexed on (resort_slug, fetched_at) to read the newest batch",
    (table) => {
      expect(indexes(table)).toContainEqual({
        unique: false,
        columns: ["resort_slug", "fetched_at"],
      });
    },
  );

  it("weather_hourly is unique on (resort_slug, point, ts) for upserts", () => {
    expect(indexes(weatherHourly)).toContainEqual({
      unique: true,
      columns: ["resort_slug", "point", "ts"],
    });
  });

  it("snotel_daily is unique on (station_id, date)", () => {
    expect(indexes(snotelDaily)).toContainEqual({ unique: true, columns: ["station_id", "date"] });
  });

  it("cam_snapshot is unique on (camera_id, captured_at) and stores a blob URL", () => {
    expect(indexes(camSnapshot)).toContainEqual({
      unique: true,
      columns: ["camera_id", "captured_at"],
    });
    const blobUrl = getTableConfig(camSnapshot).columns.find((c) => c.name === "blob_url");
    expect(blobUrl?.notNull).toBe(true);
  });

  it("adapter_run records duration, outcome, and counts per execution", () => {
    const columns = getTableConfig(adapterRun).columns.map((c) => c.name);
    expect(columns).toEqual(
      expect.arrayContaining(["job", "adapter", "duration_ms", "ok", "error", "counts"]),
    );
    expect(indexes(adapterRun)).toContainEqual({ unique: false, columns: ["job", "started_at"] });
    expect(indexes(adapterRun)).toContainEqual({
      unique: false,
      columns: ["job", "adapter", "started_at"],
    });
  });
});
