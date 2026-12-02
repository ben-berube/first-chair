import { afterEach, describe, expect, it, vi } from "vitest";

import type { ResortWeatherResponse } from "@/lib/weather/read";
import { GET } from "./route";

const get = (slug: string) =>
  GET(new Request(`http://localhost/api/resorts/${slug}/weather`), {
    params: Promise.resolve({ slug }),
  });

afterEach(() => vi.unstubAllEnvs());

describe("GET /api/resorts/[slug]/weather", () => {
  it("404s an unknown resort", async () => {
    const res = await get("not-a-resort");
    expect(res.status).toBe(404);
  });

  it("answers with the uniform shape and three points before any data exists", async () => {
    vi.stubEnv("DATABASE_URL", "");
    const res = await get("copper-mountain");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=0, s-maxage=300");
    const body = (await res.json()) as ResortWeatherResponse;
    expect(body.points.map((p) => [p.point, p.elevationM, p.source, p.hourly.length])).toEqual([
      ["base", 2960, "registry", 0],
      ["mid", 3357, "derived", 0],
      ["summit", 3753, "registry", 0],
    ]);
    expect(body.snotel.map((s) => [s.stationId, s.observations.length])).toEqual([
      ["415:CO:SNTL", 0],
      ["485:CO:SNTL", 0],
    ]);
    expect(body).toMatchObject({
      resortSlug: "copper-mountain",
      alerts: [],
      nwsForecast: [],
      fetchedAt: null,
    });
    const from = Date.parse(body.window.from);
    const to = Date.parse(body.window.to);
    expect((to - from) / 3_600_000 + 1).toBe(240);
  });
});
