import type { Layer, PickingInfo } from "@deck.gl/core";
import { MapboxOverlay } from "@deck.gl/mapbox";
import type { Map as MapLibreMap, MapSourceDataEvent } from "maplibre-gl";

import { drapeScene, type DrapedLabel, type DrapedScene } from "./drape";
import { buildFeatureLayers, candidateLabels, pickedFeature } from "./feature-layers";
import { FEATURE_PALETTE } from "./feature-style";
import { declutterLabels } from "./labels";
import type { LayerKey } from "./layer-state";
import type { DemTileSource } from "./providers";
import type { ResortFeature, ResortFeatures } from "./resort-features";
import { MERCATOR_FROM_ZOOM } from "./style";
import { DEFAULT_VIEW_MODE, type ViewMode } from "./view-mode";
import { wireframeTerrainLayer } from "./wireframe-terrain";

export type FeatureHover = { feature: ResortFeature; x: number; y: number };

export type FeatureScene = {
  features: ResortFeatures | null;
  hidden: ReadonlySet<LayerKey>;
  selectedId: string | null;
};

export type FeatureOverlayHandlers = {
  onHover: (hover: FeatureHover | null) => void;
  onClick: (feature: ResortFeature | null) => void;
};

/** Coalesces terrain tile loads and camera stops into one re-drape. */
const REDRAPE_DELAY_MS = 120;
/** Meters the camera's center elevation may drift before deck.gl's picking camera is resynced. */
const CENTER_ELEVATION_EPSILON_M = 0.5;

/**
 * deck.gl 9.4 reads `map.transform` for the camera's height and center elevation, which MapLibre 6 no longer
 * exposes. This gives it the same two numbers from public API so interleaved layers share MapLibre's camera.
 */
function provideLegacyTransform(map: MapLibreMap) {
  if ("transform" in map) return;
  Object.defineProperty(map, "transform", {
    configurable: true,
    get: () => ({ height: map.getCanvas().clientHeight, elevation: map.getCenterElevation() }),
  });
}

/**
 * deck.gl 9.4 reads `map.getProjection().type` on every frame and throws on anything but a plain "mercator" or "globe",
 * while the style's projection is a zoom expression. The overlay only draws once that expression has resolved to pure
 * Mercator, so deck.gl is told the map is Mercator.
 */
function reportMercatorToDeck(map: MapLibreMap) {
  const styleProjection = map.getProjection.bind(map);
  Object.defineProperty(map, "getProjection", {
    configurable: true,
    value: () => {
      const projection = styleProjection();
      return projection && typeof projection.type !== "string"
        ? { ...projection, type: "mercator" }
        : projection;
    },
  });
}

/**
 * Runs and lifts drawn by deck.gl inside MapLibre's render loop, over the wireframe mesh in that view mode. deck.gl's
 * TerrainExtension only drapes over its own TerrainLayer, so instead every vertex is placed on MapLibre's raster-dem
 * surface as drawn, and placed again as finer terrain tiles load or the exaggeration changes.
 */
export class FeatureOverlay {
  private readonly overlay: MapboxOverlay;
  private scene: FeatureScene = { features: null, hidden: new Set(), selectedId: null };
  private mode: ViewMode = DEFAULT_VIEW_MODE;
  private draped: DrapedScene | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private hoveredId: string | null = null;
  private syncedCenterElevation = Number.NaN;
  private opacity = 1;
  private flat: boolean;
  private labels: DrapedLabel[] = [];
  private removed = false;

  constructor(
    private readonly map: MapLibreMap,
    private readonly terrainSourceId: string,
    private readonly dem: DemTileSource,
    private readonly handlers: FeatureOverlayHandlers,
  ) {
    provideLegacyTransform(map);
    reportMercatorToDeck(map);
    this.flat = map.getZoom() >= MERCATOR_FROM_ZOOM;
    this.overlay = new MapboxOverlay({
      interleaved: true,
      layers: [],
      pickingRadius: 6,
      onHover: (info) => this.handleHover(info),
      onClick: (info) => this.handlers.onClick(pickedFeature(info)),
    });
    map.addControl(this.overlay);
    map.on("sourcedata", this.handleSourceData);
    map.on("terrain", this.scheduleRedrape);
    map.on("moveend", this.scheduleRedrape);
    map.on("move", this.recordCenterElevation);
    map.on("render", this.syncPickingCamera);
    map.on("zoom", this.trackFlatness);
    map.on("terrain", this.renderMesh);
  }

  setScene(next: FeatureScene) {
    const prev = this.scene;
    this.scene = next;
    if (next.features !== prev.features) {
      this.draped = null;
      this.clearHover();
      this.redrape();
    } else if (next.hidden !== prev.hidden || next.selectedId !== prev.selectedId) {
      this.render();
    }
  }

  /** Recolors runs and lifts for `mode`, and draws the terrain mesh under them in wireframe. */
  setMode(mode: ViewMode) {
    if (mode === this.mode) return;
    this.mode = mode;
    this.render({ relabel: false });
  }

  /** Fades runs, lifts, and labels together. Nothing is drawn at 0, so a hidden overlay costs no frame time. */
  setOpacity(value: number) {
    const next = Math.round(Math.min(1, Math.max(0, value)) * 50) / 50;
    if (next === this.opacity) return;
    const wasHidden = !this.visible();
    this.opacity = next;
    this.render({ relabel: wasHidden });
  }

  /** Places every vertex on the terrain as it is now, e.g. once the fly-in has finished raising it. */
  redrapeNow() {
    if (this.scene.features) this.redrape();
  }

  destroy() {
    if (this.removed) return;
    this.removed = true;
    clearTimeout(this.timer);
    this.map.off("sourcedata", this.handleSourceData);
    this.map.off("terrain", this.scheduleRedrape);
    this.map.off("moveend", this.scheduleRedrape);
    this.map.off("move", this.recordCenterElevation);
    this.map.off("render", this.syncPickingCamera);
    this.map.off("zoom", this.trackFlatness);
    this.map.off("terrain", this.renderMesh);
    this.map.removeControl(this.overlay);
  }

  /** Drawn only where the map is flat Mercator, the one projection deck.gl is placing vertices in. */
  private visible() {
    return this.opacity > 0 && this.flat;
  }

  private trackFlatness = () => {
    const flat = this.map.getZoom() >= MERCATOR_FROM_ZOOM;
    if (flat === this.flat) return;
    this.flat = flat;
    this.render();
  };

  private recordCenterElevation = () => {
    this.syncedCenterElevation = this.map.getCenterElevation();
  };

  /**
   * deck.gl copies MapLibre's camera for picking only on `move`, but the center elevation also changes as terrain
   * tiles load under a still camera. Without this, hover and click would pick against the camera at sea level.
   */
  private syncPickingCamera = () => {
    const elevation = this.map.getCenterElevation();
    if (Math.abs(elevation - this.syncedCenterElevation) < CENTER_ELEVATION_EPSILON_M) return;
    if (this.map.isMoving()) return;
    this.map.fire("move");
  };

  private handleSourceData = (e: MapSourceDataEvent) => {
    if (e.sourceId === this.terrainSourceId && e.tile) this.scheduleRedrape();
  };

  private scheduleRedrape = () => {
    if (!this.scene.features || this.removed) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.redrape(), REDRAPE_DELAY_MS);
  };

  private redrape() {
    clearTimeout(this.timer);
    if (this.removed) return;
    const { features } = this.scene;
    const map = this.map;
    const exaggeration = map.getTerrain()?.exaggeration ?? 1;
    this.draped = features
      ? drapeScene(features, (lng, lat) => map.queryTerrainElevation([lng, lat]), exaggeration)
      : null;
    this.render();
  }

  /** The mesh is built at the terrain's exaggeration, so it follows the terrain when that changes. */
  private renderMesh = () => {
    if (this.mode === "wireframe") this.render({ relabel: false });
  };

  /** `relabel: false` reuses the last decluttered labels, for per-frame opacity changes. */
  private render({ relabel = true }: { relabel?: boolean } = {}) {
    if (this.removed) return;
    if (!this.visible()) {
      this.overlay.setProps({ layers: [] });
      return;
    }
    const map = this.map;
    const layers: Layer[] = [];
    if (this.mode === "wireframe") {
      layers.push(
        wireframeTerrainLayer(this.dem, {
          exaggeration: map.getTerrain()?.exaggeration ?? 1,
          opacity: this.opacity,
        }),
      );
    }
    if (this.draped) {
      const { hidden, selectedId } = this.scene;
      if (relabel) {
        const canvas = map.getCanvas();
        this.labels = declutterLabels(
          candidateLabels(this.draped, hidden),
          ({ position: [lng, lat] }) => map.project([lng, lat]),
          { width: canvas.clientWidth, height: canvas.clientHeight },
        );
      }
      layers.push(
        ...buildFeatureLayers(this.draped, {
          hidden,
          selectedId,
          labels: this.labels,
          opacity: this.opacity,
          palette: FEATURE_PALETTE[this.mode],
        }),
      );
    }
    this.overlay.setProps({ layers });
  }

  private handleHover(info: PickingInfo) {
    const feature = pickedFeature(info);
    const id = feature?.id ?? null;
    if (id !== this.hoveredId) {
      this.hoveredId = id;
      this.map.getCanvas().style.cursor = feature ? "pointer" : "";
    }
    this.handlers.onHover(feature ? { feature, x: info.x, y: info.y } : null);
  }

  private clearHover() {
    if (this.hoveredId === null) return;
    this.hoveredId = null;
    this.map.getCanvas().style.cursor = "";
    this.handlers.onHover(null);
  }
}
