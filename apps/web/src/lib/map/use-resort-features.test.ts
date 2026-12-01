import type { GeoFile } from "@firstchair/geo";
import { describe, expect, it, vi } from "vitest";

import type { GeoLoader } from "./resort-geo";
import { createFeatureCache } from "./use-resort-features";

const LIFTS = {
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [-106.1558, 39.4996, 2973],
          [-106.1564, 39.4836, 3418],
        ],
      },
      properties: {
        type: "lift",
        id: "h",
        name: "American Eagle",
        ref: null,
        liftType: "mixed_lift",
        sources: [{ type: "openstreetmap", id: "way/48031627" }],
        skiAreaIds: ["a"],
      },
    },
  ],
};

function loaderWith(files: Partial<Record<string, unknown>>) {
  const file = vi.fn(async (slug: string, kind: GeoFile) => files[`${slug}/${kind}`] ?? null);
  return { file, loader: () => ({ file, manifest: async () => null }) as unknown as GeoLoader };
}

describe("createFeatureCache", () => {
  it("loads a resort once per slug", async () => {
    const { file, loader } = loaderWith({ "copper-mountain/lifts": LIFTS });
    const load = createFeatureCache(loader);
    const [a, b] = await Promise.all([load("copper-mountain"), load("copper-mountain")]);
    expect(a).toBe(b);
    expect(a?.lifts[0]?.id).toBe("way/48031627");
    expect(a?.byId.get("way/48031627")?.name).toBe("American Eagle");
    expect(file).toHaveBeenCalledTimes(3);
  });

  it("returns null when a resort has neither runs nor lifts", async () => {
    const { loader } = loaderWith({ "eldora/area": { type: "FeatureCollection", features: [] } });
    expect(await createFeatureCache(loader)("eldora")).toBeNull();
  });

  it("returns null instead of rejecting when a file is malformed", async () => {
    const { loader } = loaderWith({ "eldora/runs": { type: "FeatureCollection", features: [{}] } });
    expect(await createFeatureCache(loader)("eldora")).toBeNull();
  });
});
