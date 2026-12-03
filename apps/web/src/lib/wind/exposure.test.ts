import { createWindModel, type WindHour } from "@firstchair/weather/wind";
import { describe, expect, it } from "vitest";

import type { ResortLift } from "@/lib/map/resort-features";
import type { FeatureLiveStatus } from "@/lib/status/live";

import {
  liftTopElevation,
  liftWindClass,
  localDay,
  riskKey,
  windHoldRisks,
  windyDay,
} from "./exposure";
import { LOW_WIND_KMH, WIND_HOLD_GUST_KMH } from "./thresholds";

const HOUR_MS = 60 * 60 * 1000;
const NOW = Date.parse("2026-12-01T17:00:00Z");

const lift = (
  id: string,
  liftKind: ResortLift["liftKind"],
  topM: number | null,
  extra: Partial<ResortLift> = {},
): ResortLift => ({
  kind: "lift",
  id,
  name: id,
  liftType: null,
  liftKind,
  capacity: null,
  durationS: null,
  occupancy: null,
  lines: [
    [
      [0, 0],
      [0.01, 0.01],
    ],
  ],
  lengthM: 1500,
  verticalM: null,
  stations: [topM === null ? [0, 0] : [0, 0, topM - 400], topM === null ? [0, 0] : [0, 0, topM]],
  ...extra,
});

/** Gusts by point, constant over a day either side of NOW. */
function model(gusts: { base: number; mid: number; summit: number }, speedFactor = 0.6) {
  const hours = (gust: number): WindHour[] =>
    [-24, 0, 24].map((h) => ({
      ts: new Date(NOW + h * HOUR_MS).toISOString(),
      windSpeedKmh: gust * speedFactor,
      windGustsKmh: gust,
      windDirectionDeg: 290,
    }));
  return createWindModel([
    { point: "base", elevationM: 2960, hours: hours(gusts.base) },
    { point: "mid", elevationM: 3357, hours: hours(gusts.mid) },
    { point: "summit", elevationM: 3753, hours: hours(gusts.summit) },
  ]);
}

describe("thresholds", () => {
  it("match the spec per lift type", () => {
    expect(WIND_HOLD_GUST_KMH).toEqual({
      gondola: 60,
      detachable: 50,
      "fixed-grip": 55,
      surface: 65,
    });
    expect(LOW_WIND_KMH).toBe(25);
  });
});

describe("liftWindClass", () => {
  it("groups gondolas and trams, and surface lifts", () => {
    expect(liftWindClass(lift("g", "gondola", 3000))).toBe("gondola");
    expect(liftWindClass(lift("t", "tram", 3000))).toBe("gondola");
    expect(liftWindClass(lift("s", "surface", 3000))).toBe("surface");
    expect(liftWindClass(lift("o", "other", 3000))).toBe("fixed-grip");
  });

  it("reads OSM's detachable tag on chairs first", () => {
    expect(liftWindClass(lift("a", "chair", 3000, { detachable: true }))).toBe("detachable");
    expect(liftWindClass(lift("Timberline Express", "chair", 3000, { detachable: false }))).toBe(
      "fixed-grip",
    );
  });

  it("falls back to the name or six seats for untagged chairs", () => {
    expect(liftWindClass(lift("Timberline Express", "chair", 3000))).toBe("detachable");
    expect(liftWindClass(lift("High-Speed Quad", "chair", 3000))).toBe("detachable");
    expect(liftWindClass(lift("Super Bee", "chair", 3000, { occupancy: 6 }))).toBe("detachable");
    expect(liftWindClass(lift("Lumberjack", "chair", 3000, { occupancy: 3 }))).toBe("fixed-grip");
    expect(liftWindClass(lift("Pony Express", "chair", 3000, { name: null }))).toBe("fixed-grip");
  });
});

describe("liftTopElevation", () => {
  it("takes the highest station, then the highest point of the line, then null", () => {
    expect(liftTopElevation(lift("a", "chair", 3600))).toBe(3600);
    expect(
      liftTopElevation({
        stations: [
          [0, 0],
          [0, 1],
        ],
        lines: [
          [
            [0, 0, 3000],
            [0, 1, 3400],
          ],
        ],
      }),
    ).toBe(3400);
    expect(liftTopElevation(lift("a", "chair", null))).toBeNull();
  });
});

describe("windHoldRisks", () => {
  const lifts = [
    lift("base-chair", "chair", 3100, { detachable: true }),
    lift("mid-detach", "chair", 3400, { detachable: true }),
    lift("mid-fixed", "chair", 3400, { detachable: false }),
    lift("summit-gondola", "gondola", 3700),
    lift("summit-surface", "surface", 3700),
    lift("unmapped", "chair", null, { detachable: false }),
  ];

  it("compares each lift's top-station band with its class threshold", () => {
    const risks = windHoldRisks(lifts, model({ base: 36, mid: 53, summit: 70 }), NOW, {
      now: NOW,
    });
    expect([...risks.keys()].sort()).toEqual([
      "mid-detach",
      "summit-gondola",
      "summit-surface",
      "unmapped",
    ]);
    expect(risks.get("mid-detach")).toEqual({
      liftId: "mid-detach",
      liftClass: "detachable",
      band: "mid",
      gustKmh: 53,
      thresholdKmh: 50,
    });
    expect(risks.get("unmapped")?.band).toBe("summit");
  });

  it("needs gusts over the threshold, not at it", () => {
    const risks = windHoldRisks(lifts, model({ base: 50, mid: 55, summit: 60 }), NOW, {
      now: NOW,
    });
    expect(risks.has("base-chair")).toBe(false);
    expect(risks.has("mid-fixed")).toBe(false);
    expect(risks.has("summit-gondola")).toBe(false);
    expect(risks.has("mid-detach")).toBe(true);
  });

  it("flags nothing on a calm day or without a model", () => {
    expect(
      windHoldRisks(lifts, model({ base: 20, mid: 25, summit: 33 }), NOW, { now: NOW }).size,
    ).toBe(0);
    expect(windHoldRisks(lifts, null, NOW, { now: NOW }).size).toBe(0);
  });

  it("lets the feed's open win near now, but not for another day", () => {
    const live = new Map<string, FeatureLiveStatus>([
      ["summit-gondola", { kind: "lift", status: "open" }],
      ["summit-surface", { kind: "lift", status: "hold" }],
    ]);
    const m = model({ base: 36, mid: 53, summit: 70 });
    const near = windHoldRisks(lifts, m, NOW + 30 * 60_000, { live, now: NOW });
    expect(near.has("summit-gondola")).toBe(false);
    expect(near.has("summit-surface")).toBe(true);
    const tomorrow = windHoldRisks(lifts, m, NOW + 20 * HOUR_MS, { live, now: NOW });
    expect(tomorrow.has("summit-gondola")).toBe(true);
  });

  it("keys a set of risks independent of order", () => {
    const risks = windHoldRisks(lifts, model({ base: 36, mid: 53, summit: 70 }), NOW, {
      now: NOW,
    });
    expect(riskKey(risks)).toBe("mid-detach,summit-gondola,summit-surface,unmapped");
  });
});

describe("windyDay", () => {
  it("is off below 25 km/h sustained at the summit and on at or above it", () => {
    expect(windyDay(model({ base: 20, mid: 30, summit: 40 }), NOW, "America/Denver")).toBe(false);
    expect(windyDay(model({ base: 20, mid: 30, summit: 42 }), NOW, "America/Denver")).toBe(true);
    expect(windyDay(null, NOW, "America/Denver")).toBe(false);
  });

  it("looks at the whole local day around the moment", () => {
    const hours = (peakAt: number): WindHour[] =>
      [-30, -10, 13, 14, peakAt, 30].map((h) => ({
        ts: new Date(NOW + h * HOUR_MS).toISOString(),
        windSpeedKmh: h === peakAt ? 30 : 10,
        windGustsKmh: h === peakAt ? 45 : 15,
        windDirectionDeg: 250,
      }));
    // 17:00Z is 10:00 in Denver; 22:00 local the same day is 12 hours later, 02:00 the next is 16 hours later.
    const evening = createWindModel([{ point: "summit", elevationM: 3753, hours: hours(12) }]);
    const nextNight = createWindModel([{ point: "summit", elevationM: 3753, hours: hours(16) }]);
    expect(windyDay(evening, NOW, "America/Denver")).toBe(true);
    expect(windyDay(nextNight, NOW, "America/Denver")).toBe(false);
  });
});

describe("localDay", () => {
  it("spans local midnight to midnight", () => {
    const { from, to } = localDay(NOW, "America/Denver");
    expect(new Date(from).toISOString()).toBe("2026-12-01T07:00:00.000Z");
    expect(to - from).toBe(24 * HOUR_MS);
  });
});
