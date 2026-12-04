import type { Camera } from "@firstchair/adapters";
import { describe, expect, it } from "vitest";

import {
  anchorPanel,
  billboardHeightPx,
  cameraFocusPose,
  cameraPosition,
  canLookThrough,
  CLUSTER_MAX_ZOOM,
  clusterPoints,
  comparisonFrame,
  destination,
  lookThroughCamera,
  lookThroughPitch,
  verticalFov,
} from "./camera-geometry";

const H = 800;
/** MapLibre's default vertical field of view. */
const MAP_VFOV = 36.87;

const unionPeak: Camera = {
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

/** Meters between two points, flat-earth. */
function metersBetween(a: [number, number], b: [number, number]) {
  const dy = (b[1] - a[1]) * 111_195;
  const dx = (b[0] - a[0]) * 111_195 * Math.cos((a[1] * Math.PI) / 180);
  return Math.hypot(dx, dy);
}

describe("destination", () => {
  it("walks the given distance along the bearing", () => {
    const north = destination(-106.17, 39.47, 0, 1000);
    expect(north[0]).toBeCloseTo(-106.17, 9);
    expect(metersBetween([-106.17, 39.47], north)).toBeCloseTo(1000, 0);
    const east = destination(-106.17, 39.47, 90, 500);
    expect(east[1]).toBeCloseTo(39.47, 9);
    expect(metersBetween([-106.17, 39.47], east)).toBeCloseTo(500, 0);
  });
});

describe("look-through pitch", () => {
  it("derives the vertical field of view from the horizontal one and the frame's shape", () => {
    expect(verticalFov(60, 16 / 9)).toBeCloseTo(35.98, 1);
    expect(verticalFov(90, 1)).toBeCloseTo(90, 6);
  });

  it("tilts down by a sixth of the vertical field of view, so the horizon sits a third of the way down", () => {
    expect(lookThroughPitch(70, 16 / 9)).toBeCloseTo(90 - verticalFov(70, 16 / 9) / 6, 6);
    expect(lookThroughPitch(70, 16 / 9)).toBeCloseTo(82.83, 1);
  });

  it("stays inside the map's pitch range", () => {
    expect(lookThroughPitch(1, 16 / 9)).toBe(85);
    expect(lookThroughPitch(179, 0.5)).toBeGreaterThanOrEqual(60);
    expect(lookThroughPitch(179, 0.5)).toBeLessThan(61);
  });
});

describe("lookThroughCamera", () => {
  const base = {
    lng: -106.17495,
    lat: 39.46833,
    bearing: 25,
    viewportHeightPx: H,
    verticalFovDeg: MAP_VFOV,
  };

  it("centers where the view ray meets flat ground", () => {
    const view = lookThroughCamera({
      ...base,
      altitudeM: 3200,
      pitch: 80,
      groundAt: () => 3000,
    });
    const out = 200 / Math.tan((10 * Math.PI) / 180);
    expect(metersBetween([base.lng, base.lat], view.center)).toBeCloseTo(out, -1);
    expect(view.elevation).toBeCloseTo(3000, 0);
    expect(view.pitch).toBe(80);
    expect(view.bearing).toBe(25);
  });

  it("puts MapLibre's camera back at the webcam, on a slope", () => {
    const slope = (lng: number, lat: number) =>
      2900 + metersBetween([base.lng, base.lat], [lng, lat]) * 0.05;
    const input = { ...base, altitudeM: 3759, pitch: 82.8, groundAt: slope };
    const view = lookThroughCamera(input);
    const camera = cameraPosition(view, H, MAP_VFOV);
    expect(metersBetween([base.lng, base.lat], [camera.lng, camera.lat])).toBeLessThan(1);
    expect(camera.altitudeM).toBeCloseTo(3759, 0);
  });

  it("falls back to a center 2 km out when the ray clears every loaded tile", () => {
    const input = { ...base, altitudeM: 3759, pitch: 85, groundAt: () => null };
    const view = lookThroughCamera(input);
    expect(metersBetween([base.lng, base.lat], view.center)).toBeCloseTo(2000, -1);
    const camera = cameraPosition(view, H, MAP_VFOV);
    expect(camera.altitudeM).toBeCloseTo(3759, 0);
  });
});

describe("comparisonFrame", () => {
  const viewport = { width: 1280, height: 800 };
  const padding = { top: 0, right: 0, bottom: 0, left: 344 };

  it("spans the whole height when the camera sees as much vertically as the map", () => {
    const aspect = 16 / 9;
    const hfov = (2 * Math.atan(Math.tan((MAP_VFOV * Math.PI) / 360) * aspect) * 180) / Math.PI;
    const frame = comparisonFrame({
      viewport,
      padding,
      mapVerticalFovDeg: MAP_VFOV,
      cameraFovDeg: hfov,
      aspect,
    });
    expect(frame.height).toBeCloseTo(800, 3);
    expect(frame.width).toBeCloseTo(800 * aspect, 3);
  });

  it("is centered on the padded view's middle, where the map's camera looks", () => {
    const frame = comparisonFrame({
      viewport,
      padding,
      mapVerticalFovDeg: MAP_VFOV,
      cameraFovDeg: 30,
      aspect: 4 / 3,
    });
    expect(frame.left + frame.width / 2).toBeCloseTo(344 + (1280 - 344) / 2, 6);
    expect(frame.top + frame.height / 2).toBeCloseTo(400, 6);
    expect(frame.height).toBeLessThan(800);
  });
});

describe("billboardHeightPx", () => {
  it("is legible over the resort and capped up close", () => {
    expect(billboardHeightPx(10)).toBe(38);
    expect(billboardHeightPx(12.9)).toBeGreaterThan(38);
    expect(billboardHeightPx(16.5)).toBe(84);
    expect(billboardHeightPx(20)).toBe(84);
    for (let z = 12; z < 17; z += 0.5) {
      expect(billboardHeightPx(z + 0.5)).toBeGreaterThanOrEqual(billboardHeightPx(z));
    }
  });
});

describe("clusterPoints", () => {
  const box = { width: 80, height: 45 };
  const points = [
    { id: "excelerator", x: 100, y: 100 },
    { id: "snow-stake", x: 130, y: 110 },
    { id: "union-peak", x: 400, y: 120 },
  ];

  it("folds cards that would overlap into the first of them", () => {
    const clusters = clusterPoints(points, box, 13);
    expect(clusters.map((c) => c.lead.id)).toEqual(["excelerator", "union-peak"]);
    expect(clusters[0]!.members.map((m) => m.id)).toEqual(["snow-stake"]);
  });

  it("keeps the open camera as a lead", () => {
    const clusters = clusterPoints(points, box, 13, "snow-stake");
    expect(clusters.map((c) => c.lead.id)).toEqual(["snow-stake", "union-peak"]);
    expect(clusters[0]!.members.map((m) => m.id)).toEqual(["excelerator"]);
  });

  it("stands every camera alone from the threshold zoom", () => {
    const clusters = clusterPoints(points, box, CLUSTER_MAX_ZOOM);
    expect(clusters).toHaveLength(3);
    expect(clusters.every((c) => c.members.length === 0)).toBe(true);
  });
});

describe("anchorPanel", () => {
  const bounds = { left: 344, top: 80, right: 1268, bottom: 704 };
  const size = { width: 416, height: 300 };

  it("goes right of the billboard when it fits, centered on it", () => {
    const at = anchorPanel({
      anchor: { left: 500, top: 300, right: 580, bottom: 345 },
      size,
      bounds,
    });
    expect(at).toEqual({ left: 592, top: 172.5, side: "right" });
  });

  it("flips left near the right edge", () => {
    const at = anchorPanel({
      anchor: { left: 1100, top: 300, right: 1180, bottom: 345 },
      size,
      bounds,
    });
    expect(at.side).toBe("left");
    expect(at.left).toBe(1100 - 12 - 416);
  });

  it("stays inside the bounds", () => {
    const at = anchorPanel({
      anchor: { left: 360, top: 60, right: 440, bottom: 100 },
      size,
      bounds,
    });
    expect(at.top).toBe(80);
    expect(at.left).toBeGreaterThanOrEqual(bounds.left);
    expect(at.left + size.width).toBeLessThanOrEqual(bounds.right);
  });
});

describe("camera focus", () => {
  it("flies close enough to read the billboard, looking the way the camera does", () => {
    const pose = cameraFocusPose(unionPeak, {
      center: [0, 0],
      zoom: 12.9,
      pitch: 72,
      bearing: 150,
    });
    expect(pose).toEqual({ center: [-106.17495, 39.46833], zoom: 15.6, pitch: 60, bearing: 25 });
    expect(
      cameraFocusPose(unionPeak, { center: [0, 0], zoom: 17, pitch: 0, bearing: 0 }).zoom,
    ).toBe(17);
  });

  it("keeps the map's bearing for a camera without one, which can't be looked through", () => {
    const stake: Camera = { ...unionPeak };
    delete stake.bearing;
    expect(
      cameraFocusPose(stake, { center: [0, 0], zoom: 12, pitch: 0, bearing: 150 }).bearing,
    ).toBe(150);
    expect(canLookThrough(stake)).toBe(false);
    expect(canLookThrough(unionPeak)).toBe(true);
  });
});
