import { getDb } from "@firstchair/db";
import { createMigratedTestDatabase, type TestDatabase } from "@firstchair/db/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { GET as cron } from "@/app/api/cron/[job]/route";
import { GET as health } from "@/app/api/health/route";
import type { HealthReport } from "@/lib/health";

const adminUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!adminUrl)("cron route and health against Postgres (TEST_DATABASE_URL)", () => {
  let testDb: TestDatabase;

  beforeAll(async () => {
    testDb = await createMigratedTestDatabase(adminUrl!);
    vi.stubEnv("DATABASE_URL", testDb.url);
    vi.stubEnv("CRON_SECRET", "integration-secret");
  });

  afterAll(async () => {
    await getDb().$client.end();
    vi.unstubAllEnvs();
    await testDb?.drop();
  });

  const hit = (authorization?: string) =>
    cron(
      new Request("http://localhost/api/cron/noop", {
        headers: authorization ? { authorization } : {},
      }),
      { params: Promise.resolve({ job: "noop" }) },
    );

  it("rejects the cron route without the secret and writes nothing", async () => {
    expect((await hit()).status).toBe(401);
    const report = (await (await health()).json()) as HealthReport;
    expect(report.jobs).toEqual([]);
  });

  it("runs the no-op job with the secret, and /api/health shows the row", async () => {
    const res = await hit("Bearer integration-secret");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { runId: number };

    const healthRes = await health();
    expect(healthRes.status).toBe(200);
    const report = (await healthRes.json()) as HealthReport;
    expect(report.database.ok).toBe(true);
    expect(report.jobs).toHaveLength(1);
    expect(report.jobs[0]).toMatchObject({ job: "noop", ok: true, error: null, counts: {} });
    expect(body.runId).toBeGreaterThan(0);
  });
});
