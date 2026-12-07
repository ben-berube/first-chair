import { cameraById, type ArchivedCamera } from "@firstchair/adapters/cameras";
import type { Database } from "@firstchair/db";
import { describe, expect, it, vi } from "vitest";

import {
  captureTime,
  createCamsJob,
  DEFAULT_WRITE_BUDGET,
  isCameraDue,
  writeBudgetFromEnv,
} from "./cams";

const at = (iso: string) => new Date(iso);
const unionPeak = cameraById("copper-mountain-union-peak") as ArchivedCamera;

describe("captureTime", () => {
  const fetched = at("2026-12-01T17:00:30.400Z");

  it("trusts a recent Last-Modified, to the second", () => {
    expect(captureTime(at("2026-12-01T16:58:12.900Z"), fetched, null)).toEqual(
      at("2026-12-01T16:58:12Z"),
    );
  });

  it("falls back to the fetch for a missing, stale, or future Last-Modified", () => {
    expect(captureTime(null, fetched, null)).toEqual(at("2026-12-01T17:00:30Z"));
    expect(captureTime(at("2026-12-01T12:00:00Z"), fetched, null)).toEqual(
      at("2026-12-01T17:00:30Z"),
    );
    expect(captureTime(at("2026-12-01T17:30:00Z"), fetched, null)).toEqual(
      at("2026-12-01T17:00:30Z"),
    );
  });

  it("never repeats or goes before the previous frame", () => {
    expect(
      captureTime(at("2026-12-01T16:50:00Z"), fetched, at("2026-12-01T16:50:00Z")),
    ).toEqual(at("2026-12-01T17:00:30Z"));
  });
});

describe("scheduling", () => {
  it("is due every 10 minutes with two minutes' slack", () => {
    const now = at("2026-12-01T17:00:00Z");
    expect(isCameraDue(null, now)).toBe(true);
    expect(isCameraDue(at("2026-12-01T16:52:00Z"), now)).toBe(true);
    expect(isCameraDue(at("2026-12-01T16:53:00Z"), now)).toBe(false);
  });

  it("reads the write budget from the environment", () => {
    expect(writeBudgetFromEnv({})).toBe(DEFAULT_WRITE_BUDGET);
    expect(writeBudgetFromEnv({ CAMS_BLOB_WRITE_BUDGET: "200" })).toBe(200);
    expect(writeBudgetFromEnv({ CAMS_BLOB_WRITE_BUDGET: "unlimited" })).toBe(Infinity);
    expect(writeBudgetFromEnv({ CAMS_BLOB_WRITE_BUDGET: "lots" })).toBe(DEFAULT_WRITE_BUDGET);
  });
});

describe("cams job", () => {
  const ctx = (startedAt: Date, db: Database | null) => ({ db, job: "cams", startedAt });
  const noon = at("2026-12-01T19:00:00Z");
  const midnight = at("2026-12-02T07:00:00Z");

  it("archives only allowlisted jpeg cameras by default", async () => {
    const grab = vi.fn();
    const job = createCamsJob({ grabbers: { jpeg: grab } });
    const result = await job(ctx(noon, null));
    expect(result?.counts?.cameras).toBeGreaterThanOrEqual(1);
    expect(grab).not.toHaveBeenCalled();
  });

  it("fetches nothing without a database or at night", async () => {
    const grab = vi.fn();
    const job = createCamsJob({ cameras: () => [unionPeak], grabbers: { jpeg: grab } });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await job(ctx(noon, null)))?.counts).toMatchObject({ cameras: 1, daylight: 1, due: 0 });
    expect((await job(ctx(midnight, {} as Database)))?.counts).toMatchObject({ daylight: 0 });
    expect(grab).not.toHaveBeenCalled();
  });

  it("fails loudly when there is no frame store to write to", async () => {
    const job = createCamsJob({ cameras: () => [unionPeak], store: () => null });
    await expect(job(ctx(noon, {} as Database))).rejects.toThrow(/CAMS_BLOB_READ_WRITE_TOKEN/);
  });

  it("leaves HLS cameras to the runner unless asked", async () => {
    const hls = { ...unionPeak, kind: "hls" as const, url: "https://cams.example.com/a.m3u8" };
    const job = createCamsJob({ cameras: () => [unionPeak, hls] });
    expect((await job(ctx(midnight, null)))?.counts?.cameras).toBe(1);
    const runner = createCamsJob({ kinds: ["hls"], cameras: () => [unionPeak, hls] });
    expect((await runner(ctx(midnight, null)))?.counts?.cameras).toBe(1);
  });
});
