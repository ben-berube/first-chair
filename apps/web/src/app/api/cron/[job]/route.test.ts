import type { NewAdapterRun } from "@firstchair/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GET, POST } from "./route";

const db = vi.hoisted(() => ({
  configured: true,
  recordAdapterRun: vi.fn(async (_db: unknown, run: NewAdapterRun) => ({
    id: 42,
    adapter: null,
    ...run,
  })),
}));

vi.mock("@firstchair/db", () => ({
  isDatabaseConfigured: () => db.configured,
  getDb: () => ({}),
  recordAdapterRun: db.recordAdapterRun,
}));

const call = (job: string, authorization?: string, handler = GET) =>
  handler(
    new Request(`http://localhost/api/cron/${job}`, {
      headers: authorization ? { authorization } : {},
    }),
    { params: Promise.resolve({ job }) },
  );

describe("/api/cron/[job]", () => {
  beforeEach(() => {
    vi.stubEnv("CRON_SECRET", "test-secret");
    db.configured = true;
    db.recordAdapterRun.mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns 401 without the secret and runs nothing", async () => {
    const res = await call("noop");
    expect(res.status).toBe(401);
    expect(db.recordAdapterRun).not.toHaveBeenCalled();
  });

  it("returns 401 with the wrong secret", async () => {
    expect((await call("noop", "Bearer nope")).status).toBe(401);
  });

  it("returns 401 for unknown jobs too, so job names can't be probed", async () => {
    expect((await call("does-not-exist")).status).toBe(401);
  });

  it("returns 401 for everyone when CRON_SECRET is unset", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await call("noop", "Bearer ")).status).toBe(401);
  });

  it("runs the no-op job with the secret and writes an adapter_run row", async () => {
    const res = await call("noop", "Bearer test-secret");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ job: "noop", ok: true, runId: 42, counts: {} });
    expect(db.recordAdapterRun).toHaveBeenCalledTimes(1);
    expect(db.recordAdapterRun.mock.calls[0]?.[1]).toMatchObject({ job: "noop", ok: true });
  });

  it("accepts POST, which Vercel Schedules send by default", async () => {
    expect((await call("noop", "Bearer test-secret", POST)).status).toBe(200);
  });

  it("returns 404 for an unknown job once authorized", async () => {
    const res = await call("does-not-exist", "Bearer test-secret");
    expect(res.status).toBe(404);
    expect(db.recordAdapterRun).not.toHaveBeenCalled();
  });

  it("returns 503 when no database is configured", async () => {
    db.configured = false;
    const res = await call("noop", "Bearer test-secret");
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "DATABASE_URL is not set" });
  });
});
