import { CameraSchema } from "@firstchair/adapters";
import { describe, expect, it } from "vitest";

import type { ResortCamerasResponse } from "@/lib/cameras/read";
import { GET } from "./route";

const call = (slug: string) =>
  GET(new Request(`http://localhost/api/resorts/${slug}/cameras`), {
    params: Promise.resolve({ slug }),
  });

describe("GET /api/resorts/[slug]/cameras", () => {
  it("returns 404 for an unknown resort", async () => {
    const res = await call("not-a-resort");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "unknown resort: not-a-resort" });
  });

  it("serves Copper's registry in the Camera contract, cached at the edge", async () => {
    const res = await call("copper-mountain");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=300, s-maxage=3600");
    const body = (await res.json()) as ResortCamerasResponse;
    expect(body.resortSlug).toBe("copper-mountain");
    expect(body.webcamsUrl).toBe("https://www.coppercolorado.com/the-mountain/webcams/");
    expect(body.cameras.length).toBeGreaterThanOrEqual(4);
    for (const camera of body.cameras) expect(CameraSchema.parse(camera)).toEqual(camera);
    expect(body.cameras[0]).toMatchObject({
      id: "copper-mountain-union-peak",
      kind: "jpeg",
      position: [-106.17495, 39.46833, 3749],
    });
  });

  it("answers the same shape, with no cameras, for a resort not catalogued yet", async () => {
    const res = await call("alta");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ resortSlug: "alta", webcamsUrl: null, cameras: [] });
  });
});
