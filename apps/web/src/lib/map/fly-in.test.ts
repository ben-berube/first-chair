import { getResort, RESORTS } from "@firstchair/resorts";
import { describe, expect, it } from "vitest";

import {
  arcDegrees,
  finalReveal,
  GLOBE_REVEAL,
  globePose,
  globeZoom,
  interruptedOutcome,
  planDurationMs,
  planFlyIn,
  planFlyOut,
  RESORT_REVEAL,
  revealAt,
  TRAVEL_BUDGET_MS,
  trackValue,
  wrapLng,
  type TravelPlan,
} from "./fly-in";
import type { CameraPose } from "./pose";

const VIEWPORT = { width: 1280, height: 800 };
const GLOBE = globePose(VIEWPORT);

function resortPose(slug: string): CameraPose {
  const resort = getResort(slug);
  if (!resort) throw new Error(`no resort ${slug}`);
  return { ...resort.camera, center: [...resort.camera.center] };
}

const lastPose = (plan: TravelPlan) => plan.legs.at(-1)!.pose;

describe("wrapLng", () => {
  it.each([
    [0, 0],
    [179.5, 179.5],
    [180, -180],
    [181, -179],
    [-181, 179],
    [540, -180],
    [-106.155, -106.155],
  ])("%d -> %d", (input, expected) => {
    expect(wrapLng(input)).toBeCloseTo(expected, 9);
  });
});

describe("arcDegrees", () => {
  it("measures across the antimeridian the short way", () => {
    expect(arcDegrees([179, 0], [-179, 0])).toBeCloseTo(2, 6);
    expect(arcDegrees([0, 0], [180, 0])).toBeCloseTo(180, 6);
  });
});

describe("globeZoom", () => {
  it("fits the globe to the shorter side of the view", () => {
    expect(globeZoom({ width: 1280, height: 800 }, 0)).toBeGreaterThan(
      globeZoom({ width: 390, height: 844 }, 0),
    );
    expect(globeZoom({ width: 1280, height: 800 }, 0)).toBe(
      globeZoom({ width: 800, height: 1280 }, 0),
    );
  });

  it("stays in range for tiny and huge screens", () => {
    expect(globeZoom({ width: 1, height: 1 })).toBe(0.5);
    expect(globeZoom({ width: 10_000, height: 10_000 })).toBe(3);
  });
});

describe("globePose", () => {
  it("looks straight down on the globe, latitude kept off the poles", () => {
    expect(globePose(VIEWPORT, [-70.2, -33.3])).toMatchObject({ pitch: 0, bearing: 0 });
    expect(globePose(VIEWPORT, [10, 80]).center).toEqual([10, 60]);
    expect(globePose(VIEWPORT, [200, 0]).center).toEqual([-160, 0]);
  });
});

describe("planFlyIn from the globe", () => {
  it("ends every registry resort on exactly its camera, within the time budget", () => {
    for (const resort of RESORTS) {
      const pose = resortPose(resort.slug);
      const plan = planFlyIn(GLOBE, pose, VIEWPORT);
      expect(lastPose(plan), resort.slug).toEqual(pose);
      expect(planDurationMs(plan), resort.slug).toBeLessThan(3500);
      expect(planDurationMs(plan)).toBeLessThanOrEqual(TRAVEL_BUDGET_MS);
    }
  });

  it("pulls out to a flat orbit over the resort, then dives", () => {
    const copper = resortPose("copper-mountain");
    const [orbit, dive] = planFlyIn(GLOBE, copper, VIEWPORT).legs;
    expect(orbit).toMatchObject({
      method: "ease",
      pose: { center: copper.center, pitch: 0, bearing: 0 },
    });
    expect(orbit!.pose.zoom).toBeLessThan(GLOBE.zoom);
    expect(dive).toMatchObject({ method: "fly", pose: copper });
  });

  it("spends longer swinging round to the far side of the planet", () => {
    const near = planFlyIn(GLOBE, resortPose("copper-mountain"), VIEWPORT).legs[0]!;
    const far = planFlyIn(GLOBE, resortPose("niseko-united"), VIEWPORT).legs[0]!;
    expect(far.durationMs).toBeGreaterThan(near.durationMs);
  });

  it("raises terrain over the dive's last second and fades runs and lifts in at the very end", () => {
    const dive = planFlyIn(GLOBE, resortPose("copper-mountain"), VIEWPORT).legs[1]!;
    const d = dive.durationMs;
    expect(dive.reveal.terrain).toEqual({ to: 1, startMs: d - 1000, endMs: d - 400 });
    expect(dive.reveal.overlay).toEqual({ to: 1, startMs: d - 400, endMs: d });
    expect(revealAt(dive, GLOBE_REVEAL, 0)).toEqual(GLOBE_REVEAL);
    expect(revealAt(dive, GLOBE_REVEAL, d - 1000).terrain).toBe(0);
    expect(revealAt(dive, GLOBE_REVEAL, d)).toEqual(RESORT_REVEAL);
  });

  it.each(["niseko-united", "valle-nevado", "the-remarkables", "thredbo"])(
    "reaches %s with an exact pose",
    (slug) => {
      const pose = resortPose(slug);
      const plan = planFlyIn(globePose(VIEWPORT, [-100, 36]), pose, VIEWPORT);
      expect(lastPose(plan)).toEqual(pose);
      expect(plan.legs[0]!.pose.center).toEqual(pose.center);
    },
  );
});

describe("planFlyIn between resorts", () => {
  it("is one flyTo, longer for farther mountains, always inside the budget", () => {
    const copper = resortPose("copper-mountain");
    const neighbor = planFlyIn(copper, resortPose("winter-park"), VIEWPORT);
    const abroad = planFlyIn(copper, resortPose("niseko-united"), VIEWPORT);
    expect(neighbor.legs).toHaveLength(1);
    expect(neighbor.legs[0]!.method).toBe("fly");
    expect(abroad.legs[0]!.durationMs).toBeGreaterThan(neighbor.legs[0]!.durationMs);
    expect(abroad.legs[0]!.durationMs).toBeLessThanOrEqual(TRAVEL_BUDGET_MS);
    expect(lastPose(abroad)).toEqual(resortPose("niseko-united"));
  });

  it("drops the old resort's runs at once and fades the new ones in on arrival", () => {
    const leg = planFlyIn(resortPose("copper-mountain"), resortPose("winter-park"), VIEWPORT)
      .legs[0]!;
    expect(revealAt(leg, RESORT_REVEAL, 0).overlay).toBe(0);
    expect(revealAt(leg, RESORT_REVEAL, leg.durationMs)).toEqual(RESORT_REVEAL);
  });
});

describe("planFlyOut", () => {
  const copper = resortPose("copper-mountain");

  it("rises off the mountain, then settles on the globe it left", () => {
    const plan = planFlyOut(copper, GLOBE);
    expect(plan.legs[0]).toMatchObject({
      method: "ease",
      pose: { center: copper.center, pitch: 0, bearing: 0 },
    });
    expect(lastPose(plan)).toEqual(GLOBE);
    expect(planDurationMs(plan)).toBeLessThanOrEqual(TRAVEL_BUDGET_MS);
  });

  it("reverses the reveal: runs first, then terrain, markers back by the top", () => {
    const rise = planFlyOut(copper, GLOBE).legs[0]!;
    expect(revealAt(rise, RESORT_REVEAL, 400)).toMatchObject({ overlay: 0, terrain: 1 });
    expect(revealAt(rise, RESORT_REVEAL, 1000)).toMatchObject({ overlay: 0, terrain: 0 });
    expect(revealAt(rise, RESORT_REVEAL, rise.durationMs)).toEqual(GLOBE_REVEAL);
  });

  it("stays within budget for the far side of the planet", () => {
    const plan = planFlyOut(resortPose("niseko-united"), GLOBE);
    expect(planDurationMs(plan)).toBeLessThanOrEqual(TRAVEL_BUDGET_MS);
  });
});

describe("trackValue", () => {
  const track = { to: 1, startMs: 100, endMs: 300 };

  it("holds before the track, eases through it, and holds after", () => {
    expect(trackValue(track, 0, 0)).toBe(0);
    expect(trackValue(track, 0, 200)).toBeCloseTo(0.5, 9);
    expect(trackValue(track, 0, 150)).toBeLessThan(0.25);
    expect(trackValue(track, 0, 400)).toBe(1);
  });

  it("starts from `from` when given, whatever the channel was", () => {
    expect(trackValue({ ...track, from: 0 }, 1, 0)).toBe(0);
  });

  it("treats a zero-length track as a step", () => {
    expect(trackValue({ to: 0, startMs: 0, endMs: 0 }, 1, 0)).toBe(0);
    expect(trackValue({ to: 1, startMs: 50, endMs: 50 }, 0, 49)).toBe(0);
  });
});

describe("finalReveal", () => {
  it("is where the whole plan ends, for the reduced-motion cut", () => {
    const copper = resortPose("copper-mountain");
    expect(finalReveal(planFlyIn(GLOBE, copper, VIEWPORT), GLOBE_REVEAL)).toEqual(RESORT_REVEAL);
    expect(finalReveal(planFlyOut(copper, GLOBE), RESORT_REVEAL)).toEqual(GLOBE_REVEAL);
  });
});

describe("interruptedOutcome", () => {
  it("always lands when heading to the globe or following the URL", () => {
    expect(interruptedOutcome({ toGlobe: true, followsUrl: false, zoom: 2, targetZoom: 1.7 })).toBe(
      "land",
    );
    expect(interruptedOutcome({ toGlobe: false, followsUrl: true, zoom: 2, targetZoom: 13 })).toBe(
      "land",
    );
  });

  it("cancels a fly-in grabbed far from the mountain and lands one grabbed close to it", () => {
    expect(interruptedOutcome({ toGlobe: false, followsUrl: false, zoom: 4, targetZoom: 13 })).toBe(
      "cancel",
    );
    expect(
      interruptedOutcome({ toGlobe: false, followsUrl: false, zoom: 10.5, targetZoom: 13 }),
    ).toBe("land");
  });
});
