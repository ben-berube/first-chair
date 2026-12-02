import type { Layer, LayerProps, PickingInfo } from "@deck.gl/core";
import { PathStyleExtension, type PathStyleExtensionProps } from "@deck.gl/extensions";
import { PathLayer, ScatterplotLayer, TextLayer } from "@deck.gl/layers";

import type { DrapedLabel, DrapedPath, DrapedPoint, DrapedScene } from "./drape";
import {
  FEATURE_PALETTE,
  HOVER_COLOR,
  LIFT_WIDTH,
  liftDash,
  SELECTION_COLOR,
  type FeaturePalette,
} from "./feature-style";
import { labelSize } from "./labels";
import type { LayerKey } from "./layer-state";
import type { ResortFeature, ResortLift, ResortRun } from "./resort-features";

/** Meters on the ground, clamped in pixels, so runs thin out as the camera pulls back. */
const RUN_WIDTH_M = 12;

export type FeatureLayerOptions = {
  hidden: ReadonlySet<LayerKey>;
  selectedId: string | null;
  /** Labels to draw, already decluttered for the current camera. */
  labels: readonly DrapedLabel[];
  /** Fades every layer together, for the fly-in. */
  opacity?: number;
  /** Colors for the current view mode. */
  palette?: FeaturePalette;
};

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
  liftCasing: "lifts-casing",
  lifts: "lifts",
  stations: "lift-stations",
  selectionGlow: "selection-glow",
  selection: "selection",
  labels: "labels",
} as const;

const PICKABLE_IDS: ReadonlySet<string> = new Set([
  FEATURE_LAYER_IDS.runs,
  FEATURE_LAYER_IDS.lifts,
  FEATURE_LAYER_IDS.stations,
  FEATURE_LAYER_IDS.labels,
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
  }: FeatureLayerOptions,
): Layer[] {
  const visible = (f: ResortFeature) => isFeatureVisible(f, hidden);
  const runs = scene.runs.filter((d) => visible(d.feature));
  const lifts = hidden.has("lifts") ? [] : scene.lifts;
  const stations = hidden.has("lifts") ? [] : scene.stations;
  const selected = selectedId
    ? [...scene.runs, ...scene.lifts].filter((d) => d.feature.id === selectedId)
    : [];
  // Function accessors only rerun when their update trigger changes.
  const colors = { getColor: palette };

  return [
    new PathLayer<RunPath>({
      id: FEATURE_LAYER_IDS.runHalo,
      opacity,
      data: runs,
      getPath: pathOf,
      getColor: (d) => palette.runHalo(d.feature.difficulty),
      getWidth: palette.halo.meters,
      widthUnits: "meters",
      widthMinPixels: palette.halo.minPixels,
      widthMaxPixels: palette.halo.maxPixels,
      capRounded: true,
      jointRounded: true,
      parameters: palette.glow ? GLOW : NO_DEPTH_WRITE,
      updateTriggers: colors,
    }),
    new PathLayer<RunPath>({
      id: FEATURE_LAYER_IDS.runs,
      opacity,
      data: runs,
      getPath: pathOf,
      getColor: (d) => palette.run[d.feature.difficulty],
      getWidth: RUN_WIDTH_M,
      widthUnits: "meters",
      widthMinPixels: 2,
      widthMaxPixels: 7,
      capRounded: true,
      jointRounded: true,
      pickable: true,
      autoHighlight: true,
      highlightColor: HOVER_COLOR,
      updateTriggers: colors,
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
    new PathLayer<LiftPath>({
      id: FEATURE_LAYER_IDS.liftCasing,
      opacity,
      data: lifts,
      getPath: pathOf,
      getColor: palette.liftCasing,
      getWidth: (d) => LIFT_WIDTH[d.feature.liftKind] + (palette.glow ? 6 : 2.5),
      widthUnits: "pixels",
      capRounded: true,
      parameters: palette.glow ? GLOW : NO_DEPTH_WRITE,
      updateTriggers: { getWidth: palette },
    }),
    new PathLayer<LiftPath, PathStyleExtensionProps<LiftPath>>({
      id: FEATURE_LAYER_IDS.lifts,
      opacity,
      data: lifts,
      getPath: pathOf,
      getColor: palette.lift,
      getWidth: (d) => LIFT_WIDTH[d.feature.liftKind],
      widthUnits: "pixels",
      capRounded: true,
      getDashArray: (d) => liftDash(d.feature.liftKind),
      dashJustified: true,
      extensions: [new PathStyleExtension({ dash: true })],
      pickable: true,
      autoHighlight: true,
      highlightColor: HOVER_COLOR,
    }),
    new ScatterplotLayer<DrapedPoint>({
      id: FEATURE_LAYER_IDS.stations,
      opacity,
      data: stations,
      getPosition: (d) => d.position,
      getFillColor: palette.stationFill,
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
