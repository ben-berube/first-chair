import type { Camera } from "@firstchair/adapters";
import { describe, expect, it } from "vitest";

import { wedgeMesh } from "./camera-billboards";
import { WEDGE_LENGTH_M } from "./camera-geometry";

const camera: Camera = {
  id: "copper-mountain-union-peak",
  resortSlug: "copper-mountain",
  name: "Union Peak",
  kind: "jpeg",
  url: "https://img.hdrelay.com/frames/union.jpg",
  position: [-106.17495, 39.46833, 3749],
  bearing: 25,
  fov: 70,
  attribution: "© Copper Mountain Resort",
  attributionUrl: "https://www.coppercolorado.com/the-mountain/webcams/",
};

const meters = (a: readonly number[], b: readonly number[]) =>
  Math.hypot(
    (b[0]! - a[0]!) * 111_195 * Math.cos((a[1]! * Math.PI) / 180),
    (b[1]! - a[1]!) * 111_195,
  );

const bearingTo = (a: readonly number[], b: readonly number[]) => {
  const dx = (b[0]! - a[0]!) * Math.cos((a[1]! * Math.PI) / 180);
  const dy = b[1]! - a[1]!;
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
};

describe("wedgeMesh", () => {
  const ground = () => 3700;
  const { triangles, edge } = wedgeMesh(camera, ground);

  it("fans out along the camera's bearing and field of view, on the ground", () => {
    expect(triangles.length).toBeGreaterThan(0);
    for (const { polygon } of triangles) {
      for (const p of polygon) {
        expect(p[2]).toBe(3704);
        const d = meters(camera.position, p);
        expect(d).toBeLessThanOrEqual(WEDGE_LENGTH_M + 1);
        if (d > 1) {
          const off = ((bearingTo(camera.position, p) - 25 + 540) % 360) - 180;
          expect(Math.abs(off)).toBeLessThanOrEqual(35.5);
        }
      }
    }
  });

  it("outlines the fan from the camera, round the far arc, and back", () => {
    expect(edge[0]).toEqual(edge.at(-1));
    expect(meters(camera.position, edge[0]!)).toBeLessThan(0.01);
    const far = edge.filter((p) => Math.abs(meters(camera.position, p) - WEDGE_LENGTH_M) < 1);
    expect(far.length).toBeGreaterThanOrEqual(3);
  });

  it("fades with distance", () => {
    const rings = triangles.map((t) => t.ring);
    expect(Math.min(...rings)).toBe(0);
    expect(Math.max(...rings)).toBeGreaterThan(0);
  });

  it("draws nothing for a camera with no bearing", () => {
    const stake: Camera = { ...camera };
    delete stake.bearing;
    expect(wedgeMesh(stake, ground)).toEqual({ triangles: [], edge: [] });
  });
});
