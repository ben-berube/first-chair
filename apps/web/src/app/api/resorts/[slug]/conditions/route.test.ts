import { hasAdapter } from "@firstchair/adapters";
import { listResorts } from "@firstchair/resorts";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ConditionsSchema } from "@/lib/conditions/schema";
import { GET } from "./route";

const get = (slug: string) =>
  GET(new Request(`http://localhost/api/resorts/${slug}/conditions`), {
    params: Promise.resolve({ slug }),
  });

afterEach(() => vi.unstubAllEnvs());

describe("GET /api/resorts/[slug]/conditions", () => {
  it("404s an unknown resort", async () => {
    const res = await get("not-a-resort");
    expect(res.status).toBe(404);
  });

  it("answers Copper with a document that validates against the committed schema before any data exists", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const res = await get("copper-mountain");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=0, s-maxage=60");
    const body = ConditionsSchema.parse(await res.json());
    expect(body).toMatchObject({
      resortSlug: "copper-mountain",
      isNow: true,
      defaultUnitSystem: "imperial",
      report: { status: "no-report", observedAt: null },
      newSnow: { h24: { report: null, model: null } },
      nextStorm: { kind: "unknown" },
      alerts: { supported: true, items: [] },
      snowfall: { days: [] },
    });
  });

  it("marks the report rows of a resort with no adapter, and skips alerts outside the US", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const unwired = listResorts({ country: "US" }).find((r) => !hasAdapter(r.slug))!;
    const us = ConditionsSchema.parse(await (await get(unwired.slug)).json());
    expect(us.report.status).toBe("no-adapter");

    const abroad = listResorts().find((r) => r.country === "JP")!;
    const jp = ConditionsSchema.parse(await (await get(abroad.slug)).json());
    expect(jp).toMatchObject({
      defaultUnitSystem: "metric",
      alerts: { supported: false, items: [] },
    });
  });
});
