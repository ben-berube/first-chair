import type { Layer } from "@deck.gl/core";
import { describe, expect, it } from "vitest";

import { indexByFeature, type LiveStatusIndex } from "@/lib/status/live";
import type { ResortStatusResponse } from "@/lib/status/read";

import { drapeScene } from "./drape";
import {
  buildFeatureLayers,
  buildPulseLayers,
  buildWindBadgeLayer,
  FEATURE_LAYER_IDS,
  hasHeldLift,
  pickedFeature,
  windBadgeStations,
} from "./feature-layers";
import {
  CLOSED_RUN_SATURATION,
  desaturate,
  FEATURE_PALETTE,
  LIFT_STATUS_COLOR,
  liftColor,
  liftDash,
  runColor,
  type Rgba,
} from "./feature-style";
import type { ResortFeatures, ResortLift, ResortRun } from "./resort-features";

const run = (id: string, difficulty: ResortRun["difficulty"]): ResortRun => ({
  kind: "run",
  id,
  name: id,
  difficulty,
  rating: null,
  lines: [
    [
      [0, 0, 3000],
      [0.001, 0.001, 2900],
    ],
  ],
  lengthM: 150,
  verticalM: 100,
  avgPitchDeg: null,
  maxPitchDeg: null,
  grooming: null,
  gladed: false,
  lit: false,
});

const lift = (id: string): ResortLift => ({
  kind: "lift",
  id,
  name: id,
  liftType: "chair_lift",
  liftKind: "chair",
  capacity: null,
  durationS: null,
  occupancy: null,
  lines: [
    [
      [0, 0, 2900],
      [0.01, 0.01, 3400],
    ],
  ],
  lengthM: 1500,
  verticalM: 500,
  stations: [
    [0, 0, 2900],
    [0.01, 0.01, 3400],
  ],
});

const lifts = ["open", "closed", "hold", "scheduled", "unknown", "unmatched"].map(lift);
const runs = [run("open-run", "blue"), run("closed-run", "blue"), run("groomed-run", "green")];
const features: ResortFeatures = {
  slug: "copper-mountain",
  runs,
  lifts,
  area: null,
  byId: new Map([...runs, ...lifts].map((f) => [f.id, f])),
};
const scene = drapeScene(features, () => null, 1);

const item = { resortSlug: "copper-mountain", observedAt: "2026-12-01T17:00:00.000Z" };
const status: ResortStatusResponse = {
  resortSlug: "copper-mountain",
  coverage: "live",
  lifts: (["open", "closed", "hold", "scheduled", "unknown"] as const).map((s) => ({
    ...item,
    sourceId: s,
    name: s,
    status: s,
    featureId: s,
    featureIds: [s],
  })),
  trails: [
    { ...item, sourceId: "a", name: "a", status: "open", featureIds: ["open-run"] },
    { ...item, sourceId: "b", name: "b", status: "closed", featureIds: ["closed-run"] },
    { ...item, sourceId: "c", name: "c", status: "groomed", featureIds: ["groomed-run"] },
  ],
  snow: null,
  observedAt: item.observedAt,
  fetchedAt: item.observedAt,
  stale: false,
};
const index = indexByFeature(status);

type Accessor = (d: unknown) => Rgba;

function layer(layers: Layer[], id: string) {
  const found = layers.find((l) => l.id === id);
  if (!found) throw new Error(`no layer ${id}`);
  return found as Layer & { props: Layer["props"] & Record<string, unknown> };
}

function colorsById(layers: Layer[], id: string, prop = "getColor") {
  const l = layer(layers, id);
  const accessor = l.props[prop] as Accessor;
  const data = l.props.data as { feature: { id: string } }[];
  return Object.fromEntries(data.map((d) => [d.feature.id, accessor(d)]));
}

const build = (s: LiveStatusIndex | null = index) =>
  buildFeatureLayers(scene, { hidden: new Set(), selectedId: null, labels: [], status: s });

describe("status colors", () => {
  const p = FEATURE_PALETTE.tactical;

  it("colors lifts green-cyan open, red closed, amber on hold, dim scheduled, and leaves the rest alone", () => {
    const colors = colorsById(build(), FEATURE_LAYER_IDS.lifts);
    expect(colors.open).toEqual(LIFT_STATUS_COLOR.open);
    expect(colors.closed).toEqual(LIFT_STATUS_COLOR.closed);
    expect(colors.closed![3]).toBeLessThan(255);
    expect(colors.hold).toEqual(LIFT_STATUS_COLOR.hold);
    expect(colors.scheduled!.slice(0, 3)).toEqual(p.lift.slice(0, 3));
    expect(colors.scheduled![3]).toBeLessThan(p.lift[3]);
    expect(colors.unknown).toEqual(p.lift);
    expect(colors.unmatched).toEqual(p.lift);
  });

  it("dashes scheduled lifts", () => {
    const l = layer(build(), FEATURE_LAYER_IDS.lifts);
    const dash = l.props.getDashArray as (d: unknown) => [number, number];
    const data = l.props.data as { feature: ResortLift }[];
    const byId = Object.fromEntries(data.map((d) => [d.feature.id, dash(d)]));
    expect(byId.scheduled).toEqual(liftDash("chair", "scheduled"));
    expect(byId.scheduled).not.toEqual([0, 0]);
    expect(byId.open).toEqual([0, 0]);
  });

  it("keeps open runs' difficulty color and desaturates closed ones to 30%", () => {
    const colors = colorsById(build(), FEATURE_LAYER_IDS.runs);
    expect(colors["open-run"]).toEqual(p.run.blue);
    const closed = colors["closed-run"]!;
    const expected = desaturate(p.run.blue, CLOSED_RUN_SATURATION);
    expect(closed.slice(0, 3)).toEqual(expected.slice(0, 3));
    expect(closed[3]).toBeLessThan(255);
    expect(runColor(p, "blue", "closed")).toEqual(closed);
  });

  it("stripes only groomed runs", () => {
    const groomed = layer(build(), FEATURE_LAYER_IDS.runGroomed).props.data as {
      feature: ResortRun;
    }[];
    expect(groomed.map((d) => d.feature.id)).toEqual(["groomed-run"]);
  });

  it("draws every feature unchanged without status, or with another resort's", () => {
    for (const s of [null, { ...index, slug: "winter-park" }]) {
      const colors = colorsById(build(s), FEATURE_LAYER_IDS.lifts);
      for (const c of Object.values(colors)) expect(c).toEqual(liftColor(p, undefined));
      expect(colorsById(build(s), FEATURE_LAYER_IDS.runs)["closed-run"]).toEqual(p.run.blue);
    }
  });
});

describe("buildPulseLayers", () => {
  const pulse = (flash: { id: string; progress: number } | null = null, s = index) =>
    buildPulseLayers(scene, { hidden: new Set(), status: s, pulse: 0.5, flash });

  it("rings the top station of each held lift", () => {
    const held = layer(pulse(), FEATURE_LAYER_IDS.holdPulse).props.data as {
      feature: ResortLift;
      end: string;
      position: number[];
    }[];
    expect(held.map((d) => [d.feature.id, d.end])).toEqual([["hold", "top"]]);
    expect(hasHeldLift(scene, index)).toBe(true);
    expect(hasHeldLift(scene, null)).toBe(false);
  });

  it("rings a flashed lift at its bottom station", () => {
    const flashed = layer(pulse({ id: "open", progress: 0.1 }), FEATURE_LAYER_IDS.flash).props
      .data as { feature: ResortLift; end: string }[];
    expect(flashed.map((d) => [d.feature.id, d.end])).toEqual([["open", "bottom"]]);
    expect(layer(pulse(), FEATURE_LAYER_IDS.flash).props.data).toEqual([]);
  });

  it("draws nothing with lifts hidden", () => {
    expect(
      buildPulseLayers(scene, { hidden: new Set(["lifts"]), status: index, pulse: 0, flash: null }),
    ).toEqual([]);
  });
});

describe("wind badges", () => {
  it("sit on the top station of each lift at risk, and pick as that lift", () => {
    const badges = buildWindBadgeLayer(scene, {
      liftIds: new Set(["closed", "hold"]),
      hidden: new Set(),
    });
    const data = (badges as Layer & { props: { data: { feature: ResortLift; end: string }[] } })
      .props.data;
    expect(data.map((d) => [d.feature.id, d.end])).toEqual([
      ["closed", "top"],
      ["hold", "top"],
    ]);
    expect(pickedFeature({ layer: badges, object: data[0] } as never)?.id).toBe("closed");
  });

  it("go with the lifts when lifts are hidden", () => {
    expect(windBadgeStations(scene, new Set(["hold"]), new Set(["lifts"]))).toEqual([]);
  });
});
