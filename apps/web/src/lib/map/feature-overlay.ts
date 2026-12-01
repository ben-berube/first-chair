import type { PickingInfo } from "@deck.gl/core";
import { MapboxOverlay } from "@deck.gl/mapbox";
import type { Map as MapLibreMap, MapSourceDataEvent } from "maplibre-gl";

import { drapeScene, type DrapedScene } from "./drape";
import { buildFeatureLayers, candidateLabels, pickedFeature } from "./feature-layers";
import { declutterLabels } from "./labels";
import type { LayerKey } from "./layer-state";
import type { ResortFeature, ResortFeatures } from "./resort-features";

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
 * Runs and lifts drawn by deck.gl inside MapLibre's render loop. deck.gl's TerrainExtension only drapes over its own
 * TerrainLayer, so instead every vertex is placed on MapLibre's raster-dem surface as drawn, and placed again as
 * finer terrain tiles load or the exaggeration changes.
 */
export class FeatureOverlay {
  private readonly overlay: MapboxOverlay;
  private scene: FeatureScene = { features: null, hidden: new Set(), selectedId: null };
  private draped: DrapedScene | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private hoveredId: string | null = null;
  private syncedCenterElevation = Number.NaN;
  private removed = false;

  constructor(
    private readonly map: MapLibreMap,
    private readonly terrainSourceId: string,
    private readonly handlers: FeatureOverlayHandlers,
  ) {
    provideLegacyTransform(map);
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

  destroy() {
    if (this.removed) return;
    this.removed = true;
    clearTimeout(this.timer);
    this.map.off("sourcedata", this.handleSourceData);
    this.map.off("terrain", this.scheduleRedrape);
    this.map.off("moveend", this.scheduleRedrape);
    this.map.off("move", this.recordCenterElevation);
    this.map.off("render", this.syncPickingCamera);
    this.map.removeControl(this.overlay);
  }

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
    const { features } = this.scene;
    if (this.removed) return;
    if (!features) {
      this.draped = null;
      this.overlay.setProps({ layers: [] });
      return;
    }
    const map = this.map;
    const exaggeration = map.getTerrain()?.exaggeration ?? 1;
    this.draped = drapeScene(
      features,
      (lng, lat) => map.queryTerrainElevation([lng, lat]),
      exaggeration,
    );
    this.render();
  }

  private render() {
    if (this.removed || !this.draped) return;
    const { hidden, selectedId } = this.scene;
    const map = this.map;
    const canvas = map.getCanvas();
    const labels = declutterLabels(
      candidateLabels(this.draped, hidden),
      ({ position: [lng, lat] }) => map.project([lng, lat]),
      { width: canvas.clientWidth, height: canvas.clientHeight },
    );
    this.overlay.setProps({
      layers: buildFeatureLayers(this.draped, { hidden, selectedId, labels }),
    });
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
