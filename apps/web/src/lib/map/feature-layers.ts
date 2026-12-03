import type { Layer, LayerProps, PickingInfo } from "@deck.gl/core";
import { PathStyleExtension, type PathStyleExtensionProps } from "@deck.gl/extensions";
import { IconLayer, PathLayer, ScatterplotLayer, TextLayer } from "@deck.gl/layers";

import type { LiftStatusValue } from "@firstchair/adapters";

import type { FeatureLiveStatus, LiveStatusIndex, RunLiveStatus } from "@/lib/status/live";

import type { DrapedLabel, DrapedPath, DrapedPoint, DrapedScene } from "./drape";
import {
  FEATURE_PALETTE,
  HOVER_COLOR,
  LIFT_WIDTH,
  liftCasingColor,
  liftColor,
  liftDash,
  runColor,
  runHaloColor,
  SELECTION_COLOR,
  type FeaturePalette,
  type Rgba,
} from "./feature-style";
import { labelSize } from "./labels";
import type { LayerKey } from "./layer-state";
import type { ResortFeature, ResortLift, ResortRun } from "./resort-features";

/** Meters on the ground, clamped in pixels, so runs thin out as the camera pulls back. */
const RUN_WIDTH_M = 12;

/** A lift picked from the panel rings outward from its bottom station this many times. */
export const FLASH_RINGS = 3;

export type FeatureLayerOptions = {
  hidden: ReadonlySet<LayerKey>;
  selectedId: string | null;
  /** Labels to draw, already decluttered for the current camera. */
  labels: readonly DrapedLabel[];
  /** Fades every layer together, for the fly-in. */
  opacity?: number;
  /** Colors for the current view mode. */
  palette?: FeaturePalette;
  /** Live status; ignored unless it is for the resort in `scene`. */
  status?: LiveStatusIndex | null;
};

export type PulseLayerOptions = Pick<
  FeatureLayerOptions,
  "hidden" | "opacity" | "palette" | "status"
> & {
  /** 0 to 1, looping: where the ring over each held lift's top station is in its slow pulse. */
  pulse: number;
  /** A lift to ring at its bottom station, and how far (0 to 1) through its rings it is. */
  flash: { id: string; progress: number } | null;
};

const NO_STATUS: ReadonlyMap<string, FeatureLiveStatus> = new Map();

export function liveStatusFor(
  scene: DrapedScene,
  status: LiveStatusIndex | null | undefined,
): ReadonlyMap<string, FeatureLiveStatus> {
  return status && status.slug === scene.slug ? status.byFeature : NO_STATUS;
}

export function liftStatusOf(
  live: ReadonlyMap<string, FeatureLiveStatus>,
  lift: ResortLift,
): LiftStatusValue | undefined {
  const s = live.get(lift.id);
  return s?.kind === "lift" ? s.status : undefined;
}

export function runStatusOf(
  live: ReadonlyMap<string, FeatureLiveStatus>,
  run: ResortRun,
): RunLiveStatus | undefined {
  const s = live.get(run.id);
  return s?.kind === "run" ? s : undefined;
}

/** An expanding ring that fades as it grows, for `phase` 0 to 1. */
function ring(color: Rgba, phase: number, fromPx: number, toPx: number) {
  return {
    radius: fromPx + (toPx - fromPx) * phase,
    color: [color[0], color[1], color[2], Math.round(235 * (1 - phase))] as Rgba,
  };
}

/** Decorations under or over a feature's own line: drawn without writing depth so they never z-fight with it. */
const NO_DEPTH_WRITE = { depthWriteEnabled: false } as const;

/** A halo that adds its light to what is under it. */
const GLOW: LayerProps["parameters"] = {
  depthWriteEnabled: false,
  blend: true,
  blendColorOperation: "add",
  blendColorSrcFactor: "src-alpha",
  blendColorDstFactor: "one",
  blendAlphaOperation: "add",
  blendAlphaSrcFactor: "one",
  blendAlphaDstFactor: "one-minus-src-alpha",
};

export const FEATURE_LAYER_IDS = {
  runHalo: "runs-halo",
  runs: "runs",
  runStripe: "runs-double-black-stripe",
  runGroomed: "runs-groomed",
  liftCasing: "lifts-casing",
  lifts: "lifts",
  stations: "lift-stations",
  holdPulse: "lift-hold-pulse",
  flash: "lift-flash",
  selectionGlow: "selection-glow",
  selection: "selection",
  labels: "labels",
  windBadges: "lift-wind-badges",
} as const;

const PICKABLE_IDS: ReadonlySet<string> = new Set([
  FEATURE_LAYER_IDS.runs,
  FEATURE_LAYER_IDS.lifts,
  FEATURE_LAYER_IDS.stations,
  FEATURE_LAYER_IDS.labels,
  FEATURE_LAYER_IDS.windBadges,
]);

type Picked = DrapedPath | DrapedPoint | DrapedLabel;

/** The run or lift under a deck.gl pick, or null for empty map and decorative layers. */
export function pickedFeature(info: PickingInfo): ResortFeature | null {
  if (!info.layer || !PICKABLE_IDS.has(info.layer.id)) return null;
  return (info.object as Picked | undefined)?.feature ?? null;
}

export function isFeatureVisible(f: ResortFeature, hidden: ReadonlySet<LayerKey>): boolean {
  return f.kind === "run" ? !hidden.has(f.difficulty) : !hidden.has("lifts");
}

/** Labels that may be drawn before decluttering: none with labels off, and none for hidden features. */
export function candidateLabels(scene: DrapedScene, hidden: ReadonlySet<LayerKey>): DrapedLabel[] {
  return hidden.has("labels")
    ? []
    : scene.labels.filter((d) => isFeatureVisible(d.feature, hidden));
}

type RunPath = DrapedPath<ResortRun>;
type LiftPath = DrapedPath<ResortLift>;

const pathOf = (d: DrapedPath) => d.path;

/** deck.gl layers for one resort's runs and lifts, bottom to top. */
export function buildFeatureLayers(
  scene: DrapedScene,
  {
    hidden,
    selectedId,
    labels,
    opacity = 1,
    palette = FEATURE_PALETTE.tactical,
    status,
  }: FeatureLayerOptions,
): Layer[] {
  const visible = (f: ResortFeature) => isFeatureVisible(f, hidden);
  const runs = scene.runs.filter((d) => visible(d.feature));
  const lifts = hidden.has("lifts") ? [] : scene.lifts;
  const stations = hidden.has("lifts") ? [] : scene.stations;
  const selected = selectedId
    ? [...scene.runs, ...scene.lifts].filter((d) => d.feature.id === selectedId)
    : [];
  const live = liveStatusFor(scene, status);
  const runStatus = (d: RunPath) => runStatusOf(live, d.feature)?.status;
  const liftStatus = (d: { feature: ResortLift }) => liftStatusOf(live, d.feature);
  const groomed = runs.filter((d) => runStatusOf(live, d.feature)?.groomed);
  // Function accessors only rerun when their update trigger changes.
  const colors = { getColor: palette };
  const liveColors = { getColor: [palette, live] };

  return [
    new PathLayer<RunPath>({
      id: FEATURE_LAYER_IDS.runHalo,
      opacity,
      data: runs,
      getPath: pathOf,
      getColor: (d) => runHaloColor(palette, d.feature.difficulty, runStatus(d)),
      getWidth: palette.halo.meters,
      widthUnits: "meters",
      widthMinPixels: palette.halo.minPixels,
      widthMaxPixels: palette.halo.maxPixels,
      capRounded: true,
      jointRounded: true,
      parameters: palette.glow ? GLOW : NO_DEPTH_WRITE,
      updateTriggers: liveColors,
    }),
    new PathLayer<RunPath>({
      id: FEATURE_LAYER_IDS.runs,
      opacity,
      data: runs,
      getPath: pathOf,
      getColor: (d) => runColor(palette, d.feature.difficulty, runStatus(d)),
      getWidth: RUN_WIDTH_M,
      widthUnits: "meters",
      widthMinPixels: 2,
      widthMaxPixels: 7,
      capRounded: true,
      jointRounded: true,
      pickable: true,
      autoHighlight: true,
      highlightColor: HOVER_COLOR,
      updateTriggers: liveColors,
    }),
    new PathLayer<RunPath>({
      id: FEATURE_LAYER_IDS.runStripe,
      opacity,
      data: runs.filter((d) => d.feature.difficulty === "double-black"),
      getPath: pathOf,
      getColor: palette.doubleBlackStripe,
      getWidth: 1,
      widthUnits: "pixels",
      parameters: NO_DEPTH_WRITE,
    }),
    new PathLayer<RunPath, PathStyleExtensionProps<RunPath>>({
      id: FEATURE_LAYER_IDS.runGroomed,
      opacity,
      data: groomed,
      getPath: pathOf,
      getColor: palette.groomed,
      getWidth: 1.5,
      widthUnits: "pixels",
      getDashArray: [1, 2.5],
      extensions: [new PathStyleExtension({ dash: true })],
      parameters: NO_DEPTH_WRITE,
    }),
    new PathLayer<LiftPath>({
      id: FEATURE_LAYER_IDS.liftCasing,
      opacity,
      data: lifts,
      getPath: pathOf,
      getColor: (d) => liftCasingColor(palette, liftStatus(d)),
      getWidth: (d) => LIFT_WIDTH[d.feature.liftKind] + (palette.glow ? 6 : 2.5),
      widthUnits: "pixels",
      capRounded: true,
      parameters: palette.glow ? GLOW : NO_DEPTH_WRITE,
      updateTriggers: { getWidth: palette, ...liveColors },
    }),
    new PathLayer<LiftPath, PathStyleExtensionProps<LiftPath>>({
      id: FEATURE_LAYER_IDS.lifts,
      opacity,
      data: lifts,
      getPath: pathOf,
      getColor: (d) => liftColor(palette, liftStatus(d)),
      getWidth: (d) => LIFT_WIDTH[d.feature.liftKind],
      widthUnits: "pixels",
      capRounded: true,
      getDashArray: (d) => liftDash(d.feature.liftKind, liftStatus(d)),
      dashJustified: true,
      extensions: [new PathStyleExtension({ dash: true })],
      pickable: true,
      autoHighlight: true,
      highlightColor: HOVER_COLOR,
      updateTriggers: { ...liveColors, getDashArray: live },
    }),
    new ScatterplotLayer<DrapedPoint>({
      id: FEATURE_LAYER_IDS.stations,
      opacity,
      data: stations,
      getPosition: (d) => d.position,
      getFillColor: (d) =>
        liftStatus(d) === "hold" ? palette.liftStatus.hold : palette.stationFill,
      getLineColor: palette.stationLine,
      getRadius: 4,
      radiusUnits: "pixels",
      stroked: true,
      lineWidthUnits: "pixels",
      getLineWidth: 1.5,
      billboard: true,
      pickable: true,
      autoHighlight: true,
      highlightColor: SELECTION_COLOR,
      updateTriggers: { getFillColor: [palette, live] },
    }),
    new PathLayer<DrapedPath>({
      id: FEATURE_LAYER_IDS.selectionGlow,
      opacity,
      data: selected,
      getPath: pathOf,
      getColor: [SELECTION_COLOR[0], SELECTION_COLOR[1], SELECTION_COLOR[2], 90],
      getWidth: 14,
      widthUnits: "pixels",
      capRounded: true,
      jointRounded: true,
      parameters: NO_DEPTH_WRITE,
    }),
    new PathLayer<DrapedPath>({
      id: FEATURE_LAYER_IDS.selection,
      opacity,
      data: selected,
      getPath: pathOf,
      getColor: SELECTION_COLOR,
      getWidth: 4,
      widthUnits: "pixels",
      capRounded: true,
      jointRounded: true,
      parameters: NO_DEPTH_WRITE,
    }),
    new TextLayer<DrapedLabel>({
      id: FEATURE_LAYER_IDS.labels,
      opacity,
      data: labels,
      getText: (d) => d.text,
      getPosition: (d) => d.position,
      getSize: labelSize,
      getColor: (d) => (d.feature.kind === "lift" ? palette.label.lift : palette.label.run),
      fontFamily: "ui-sans-serif, system-ui, sans-serif",
      fontWeight: 600,
      characterSet: "auto",
      fontSettings: { sdf: true, fontSize: 48, buffer: 6 },
      outlineWidth: 3,
      outlineColor: palette.label.outline,
      getTextAnchor: "middle",
      getAlignmentBaseline: "center",
      pickable: true,
      updateTriggers: colors,
    }),
  ];
}

/** Whether any lift drawn in `scene` is on hold, so its top station needs the pulse. */
export function hasHeldLift(
  scene: DrapedScene,
  status: LiveStatusIndex | null | undefined,
): boolean {
  const live = liveStatusFor(scene, status);
  return live.size > 0 && scene.lifts.some((d) => liftStatusOf(live, d.feature) === "hold");
}

/**
 * The animated rings, kept apart from `buildFeatureLayers` so a pulse frame rebuilds only these and not every run's
 * attributes. Drawn over everything else.
 */
export function buildPulseLayers(
  scene: DrapedScene,
  {
    hidden,
    opacity = 1,
    palette = FEATURE_PALETTE.tactical,
    status,
    pulse,
    flash,
  }: PulseLayerOptions,
): Layer[] {
  if (hidden.has("lifts")) return [];
  const live = liveStatusFor(scene, status);
  const held = scene.stations.filter(
    (d) => d.end === "top" && liftStatusOf(live, d.feature) === "hold",
  );
  const flashed = flash
    ? scene.stations.filter((d) => d.end === "bottom" && d.feature.id === flash.id)
    : [];
  const holdRing = ring(palette.liftStatus.hold, pulse, 6, 22);
  const flashRing = ring(SELECTION_COLOR, ((flash?.progress ?? 0) * FLASH_RINGS) % 1, 6, 34);
  return [
    new ScatterplotLayer<DrapedPoint>({
      id: FEATURE_LAYER_IDS.holdPulse,
      opacity,
      data: held,
      getPosition: (d) => d.position,
      getRadius: holdRing.radius,
      getLineColor: holdRing.color,
      radiusUnits: "pixels",
      filled: false,
      stroked: true,
      lineWidthUnits: "pixels",
      getLineWidth: 2,
      billboard: true,
      parameters: NO_DEPTH_WRITE,
    }),
    new ScatterplotLayer<DrapedPoint>({
      id: FEATURE_LAYER_IDS.flash,
      opacity,
      data: flashed,
      getPosition: (d) => d.position,
      getRadius: flashRing.radius,
      getLineColor: flashRing.color,
      radiusUnits: "pixels",
      filled: false,
      stroked: true,
      lineWidthUnits: "pixels",
      getLineWidth: 3,
      billboard: true,
      parameters: NO_DEPTH_WRITE,
    }),
  ];
}

/** An amber disc with lucide's wind glyph, for lifts at risk of a wind hold. */
const WIND_BADGE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><circle cx="24" cy="24" r="21" fill="#f59e0b" stroke="#0b0d12" stroke-width="4"/><g transform="translate(11 11) scale(1.08)" fill="none" stroke="#0b0d12" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12.8 19.6A2 2 0 1 0 14 16H2"/><path d="M17.5 8a2.5 2.5 0 1 1 2 4H2"/><path d="M9.8 4.4A2 2 0 1 1 11 8H2"/></g></svg>`;
export const WIND_BADGE_ICON = {
  id: "wind-badge",
  url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(WIND_BADGE_SVG)}`,
  width: 48,
  height: 48,
  mask: false,
} as const;

/** The top stations of drawn lifts in `liftIds`, where their wind badges go. */
export function windBadgeStations(
  scene: DrapedScene,
  liftIds: ReadonlySet<string>,
  hidden: ReadonlySet<LayerKey>,
): DrapedPoint[] {
  if (hidden.has("lifts") || liftIds.size === 0) return [];
  return scene.stations.filter((d) => d.end === "top" && liftIds.has(d.feature.id));
}

/** A small wind badge beside the top station of each lift likely to go on wind hold. Picks as its lift. */
export function buildWindBadgeLayer(
  scene: DrapedScene,
  {
    liftIds,
    hidden,
    opacity = 1,
  }: { liftIds: ReadonlySet<string>; hidden: ReadonlySet<LayerKey>; opacity?: number },
): Layer {
  return new IconLayer<DrapedPoint>({
    id: FEATURE_LAYER_IDS.windBadges,
    opacity,
    data: windBadgeStations(scene, liftIds, hidden),
    getPosition: (d) => d.position,
    getIcon: () => WIND_BADGE_ICON,
    getSize: 18,
    sizeUnits: "pixels",
    getPixelOffset: [11, -11],
    billboard: true,
    pickable: true,
    parameters: NO_DEPTH_WRITE,
  });
}
