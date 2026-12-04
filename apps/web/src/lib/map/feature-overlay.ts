import type { Layer, PickingInfo } from "@deck.gl/core";
import { MapboxOverlay } from "@deck.gl/mapbox";
import type { WindStop } from "@firstchair/weather/wind";
import type { Map as MapLibreMap, MapSourceDataEvent } from "maplibre-gl";

import type { LiveStatusIndex } from "@/lib/status/live";

import { CameraBillboards, type CameraMarker, type CameraScene } from "./camera-billboards";
import { drapeScene, type DrapedLabel, type DrapedScene } from "./drape";
import {
  buildFeatureLayers,
  buildPulseLayers,
  buildWindBadgeLayer,
  candidateLabels,
  hasHeldLift,
  pickedFeature,
} from "./feature-layers";
import { FEATURE_PALETTE } from "./feature-style";
import { declutterLabels } from "./labels";
import type { LayerKey } from "./layer-state";
import type { DemTileSource } from "./providers";
import type { ResortFeature, ResortFeatures } from "./resort-features";
import { snowTintLayer, type SnowScene } from "./snow-tint";
import { MERCATOR_FROM_ZOOM } from "./style";
import { DEFAULT_VIEW_MODE, type ViewMode } from "./view-mode";
import { sampleHeights, windParticleLayer, type WindBox, type WindHeights } from "./wind-particles";
import { wireframeTerrainLayer } from "./wireframe-terrain";

export type FeatureHover = { feature: ResortFeature; x: number; y: number };
export type CameraHover = { marker: CameraMarker; x: number; y: number };

/** The wind overlay at one moment: particles flowing through `box`, and a badge on each lift at risk of a hold. */
export type WindScene = {
  box: WindBox;
  /** Wind at base, mid, and summit, lowest first. */
  stops: readonly WindStop[];
  /** Lift ids likely to go on wind hold. Pass the same set while it is unchanged, so badges aren't rebuilt. */
  atRisk: ReadonlySet<string>;
};

export type FeatureScene = {
  features: ResortFeatures | null;
  hidden: ReadonlySet<LayerKey>;
  selectedId: string | null;
  /** Live lift and trail status, drawn only when it is for `features`' resort. */
  status: LiveStatusIndex | null;
  /** A lift to ring at its bottom station, e.g. when picked from the lifts panel. A new object rings again. */
  flash: { id: string } | null;
};

/** One slow pulse on a held lift's top station. */
export const HOLD_PULSE_MS = 2400;
export const FLASH_MS = 2400;
/** Ring frames are throttled to about 30 a second; the rest of the scene isn't redrawn for them. */
const PULSE_FRAME_MS = 33;
/** Where a ring sits when motion is reduced: still, and clearly visible. */
const STILL_PHASE = 0.3;
/** Where the wind particles stand when motion is reduced, in seconds of flow: streaks spread through their lives. */
const STILL_WIND_CLOCK = 1.3;

const EMPTY_SCENE: FeatureScene = {
  features: null,
  hidden: new Set(),
  selectedId: null,
  status: null,
  flash: null,
};

export type FeatureOverlayHandlers = {
  onHover: (hover: FeatureHover | null) => void;
  onClick: (feature: ResortFeature | null) => void;
  onCameraHover: (hover: CameraHover | null) => void;
  onCameraClick: (marker: CameraMarker) => void;
  /** Where each camera billboard stands on screen, whenever that changes; empty while none is drawn. */
  onCameraMarkers: (markers: CameraMarker[]) => void;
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
 * surface as drawn, and placed again as finer terrain tiles load or the exaggeration changes. Modeled snow sits under
 * them as its own terrain mesh (`snow-tint.ts`); a timeline frame changes only its uniforms, not the other layers.
 * Wind particles (`wind-particles.ts`) flow over a heightmap sampled from the same surface at the same moments, and
 * keep MapLibre repainting while they are on screen. Webcam billboards (`camera-billboards.ts`) stand on top of it all.
 */
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export class FeatureOverlay {
  private readonly overlay: MapboxOverlay;
  private scene: FeatureScene = EMPTY_SCENE;
  private mode: ViewMode = DEFAULT_VIEW_MODE;
  private draped: DrapedScene | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private hoveredId: string | null = null;
  private syncedCenterElevation = Number.NaN;
  private opacity = 1;
  private flat: boolean;
  private labels: DrapedLabel[] = [];
  private removed = false;
  /** The last full render's layers, reused by ring-only frames. */
  private staticLayers: Layer[] = [];
  private pulseLayers: Layer[] = [];
  private snow: SnowScene | null = null;
  /** Rebuilt on its own as the timeline moves, without touching runs, lifts, or labels. */
  private snowLayer: Layer | null = null;
  private frame: number | undefined;
  private lastPulseAt = 0;
  private flashStartedAt = 0;
  private flashTimer: ReturnType<typeof setTimeout> | undefined;
  private wind: WindScene | null = null;
  /** The drawn terrain under the wind box, and the exaggeration it was sampled at. */
  private windHeights: { box: WindBox; heights: WindHeights; exaggeration: number } | null = null;
  private windLayer: Layer | null = null;
  private badgeLayer: Layer | null = null;
  private badgeInputs: readonly unknown[] = [];
  private windFrame: number | undefined;
  private readonly windStartedAt = performance.now();
  private readonly cameras: CameraBillboards;
  private hoveringCamera = false;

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
      onClick: (info) => {
        const camera = this.cameras.pick(info);
        if (camera) this.handlers.onCameraClick(camera);
        else this.handlers.onClick(pickedFeature(info));
      },
    });
    this.cameras = new CameraBillboards(map, {
      onChange: () => {
        if (!this.removed && this.visible()) this.commit();
      },
      onMarkers: (markers) => this.handlers.onCameraMarkers(markers),
      visible: () => this.visible(),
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
    } else if (
      next.hidden !== prev.hidden ||
      next.selectedId !== prev.selectedId ||
      next.status !== prev.status
    ) {
      this.render();
    }
    if (next.flash && next.flash !== prev.flash) this.startFlash();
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

  /** Shades modeled snow accumulation onto the terrain under the runs and lifts, or clears it for null. */
  setSnow(next: SnowScene | null) {
    if (next === this.snow) return;
    this.snow = next;
    if (this.removed || !this.visible()) return;
    this.buildSnow();
    this.commit();
  }

  /** Flows wind particles over the terrain and badges lifts at risk of a wind hold, or clears both for null. */
  setWind(next: WindScene | null) {
    if (next === this.wind) return;
    const boxChanged = next?.box !== this.wind?.box;
    this.wind = next;
    if (next && boxChanged) this.sampleWindHeights();
    if (this.removed || !this.visible()) return;
    this.buildWind();
    this.commit();
    this.animateWind();
  }

  /** Stands the resort's webcams on the terrain as billboards, or clears them for null. */
  setCameras(next: CameraScene | null) {
    const hadCameras = this.cameras.hasCameras();
    this.cameras.setScene(next);
    if (this.cameras.hasCameras() && !hadCameras) this.redrape();
  }

  /** Requests and timers the thumbnail refresh holds. */
  pendingCameraRefreshes() {
    return this.cameras.pendingRefreshes();
  }

  /** Places every vertex on the terrain as it is now, e.g. once the fly-in has finished raising it. */
  redrapeNow() {
    if (this.scene.features || this.cameras.hasCameras()) this.redrape();
  }

  destroy() {
    if (this.removed) return;
    this.removed = true;
    clearTimeout(this.timer);
    clearTimeout(this.flashTimer);
    if (this.frame !== undefined) cancelAnimationFrame(this.frame);
    if (this.windFrame !== undefined) cancelAnimationFrame(this.windFrame);
    this.cameras.destroy();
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
    if ((!this.scene.features && !this.wind && !this.cameras.hasCameras()) || this.removed) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.redrape(), REDRAPE_DELAY_MS);
  };

  private redrape() {
    clearTimeout(this.timer);
    if (this.removed) return;
    const { features } = this.scene;
    const map = this.map;
    const exaggeration = map.getTerrain()?.exaggeration ?? 1;
    const sample = (lng: number, lat: number) => map.queryTerrainElevation([lng, lat]);
    this.draped = features ? drapeScene(features, sample, exaggeration) : null;
    // Unlike runs, billboards stand on the surface MapLibre draws right now (sea level where no tile has loaded),
    // because the HTML over them is placed with map.project, which reads that same surface.
    this.cameras.place(sample);
    this.sampleWindHeights();
    this.render();
  }

  /** The meshes are built at the terrain's exaggeration, so they follow the terrain when that changes. */
  private renderMesh = () => {
    this.sampleWindHeights();
    if (this.mode === "wireframe") this.render({ relabel: false });
    else if ((this.snow || this.wind) && this.visible()) {
      this.buildSnow();
      this.buildWind();
      this.commit();
      this.animateWind();
    }
  };

  /** Reads the drawn terrain under the wind box, where the particles take their heights from. */
  private sampleWindHeights() {
    const wind = this.wind;
    const terrain = this.map.getTerrain();
    if (!wind || !terrain) return;
    const map = this.map;
    this.windHeights = {
      box: wind.box,
      heights: sampleHeights(wind.box, (lng, lat) => map.queryTerrainElevation([lng, lat])),
      exaggeration: terrain.exaggeration ?? 1,
    };
  }

  private buildWind() {
    const wind = this.wind;
    const sampled = wind && this.windHeights?.box === wind.box ? this.windHeights : null;
    if (!wind || !sampled) {
      this.windLayer = null;
      this.badgeLayer = null;
      this.badgeInputs = [];
      return;
    }
    const still = reducedMotion();
    this.windLayer = windParticleLayer({
      box: wind.box,
      heights: sampled.heights,
      stops: wind.stops,
      mode: this.mode,
      exaggeration: sampled.exaggeration,
      fade: this.opacity,
      clock: still ? () => STILL_WIND_CLOCK : () => (performance.now() - this.windStartedAt) / 1000,
    });
    const inputs = [wind.atRisk, this.draped, this.scene.hidden, this.opacity];
    if (inputs.some((v, i) => v !== this.badgeInputs[i])) {
      this.badgeInputs = inputs;
      this.badgeLayer = this.draped
        ? buildWindBadgeLayer(this.draped, {
            liftIds: wind.atRisk,
            hidden: this.scene.hidden,
            opacity: this.opacity,
          })
        : null;
    }
  }

  private needsWindFrames() {
    return this.windLayer !== null && this.visible() && !reducedMotion();
  }

  /** Repaints the map every frame while particles are on screen; they read the clock as they draw. */
  private animateWind() {
    if (this.windFrame !== undefined || !this.needsWindFrames()) return;
    const tick = () => {
      this.windFrame = undefined;
      if (this.removed || !this.needsWindFrames()) return;
      this.map.triggerRepaint();
      this.windFrame = requestAnimationFrame(tick);
    };
    this.windFrame = requestAnimationFrame(tick);
  }

  private buildSnow() {
    this.snowLayer = this.snow
      ? snowTintLayer(this.dem, {
          exaggeration: this.map.getTerrain()?.exaggeration ?? 1,
          fade: this.opacity,
          mode: this.mode,
          scene: this.snow,
        })
      : null;
  }

  /**
   * Snow under everything, then wind, the wireframe, runs, lifts, and labels, then the rings and wind badges, then the
   * camera wedges and billboards.
   */
  private commit() {
    const layers: Layer[] = [];
    if (this.snowLayer) layers.push(this.snowLayer);
    if (this.windLayer) layers.push(this.windLayer);
    layers.push(...this.staticLayers, ...this.pulseLayers);
    if (this.badgeLayer) layers.push(this.badgeLayer);
    layers.push(...this.cameras.layers(this.opacity));
    this.overlay.setProps({ layers });
  }

  /** `relabel: false` reuses the last decluttered labels, for per-frame opacity changes. */
  private render({ relabel = true }: { relabel?: boolean } = {}) {
    if (this.removed) return;
    if (!this.visible()) {
      this.overlay.setProps({ layers: [] });
      return;
    }
    const map = this.map;
    this.buildSnow();
    this.buildWind();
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
          status: this.scene.status,
        }),
      );
    }
    this.staticLayers = layers;
    this.renderPulse();
    this.animate();
    this.animateWind();
  }

  private flashProgress(now: number): number | null {
    if (!this.scene.flash) return null;
    const progress = (now - this.flashStartedAt) / FLASH_MS;
    return progress < 1 ? progress : null;
  }

  private startFlash() {
    this.flashStartedAt = performance.now();
    clearTimeout(this.flashTimer);
    // With reduced motion there are no frames to notice the flash ending, so a timer clears it.
    this.flashTimer = setTimeout(() => this.renderPulse(), FLASH_MS + PULSE_FRAME_MS);
    this.renderPulse();
    this.animate();
  }

  /** Redraws only the rings over the last full render. */
  private renderPulse(now = performance.now()) {
    if (this.removed) return;
    if (!this.visible()) {
      this.overlay.setProps({ layers: [] });
      return;
    }
    const still = reducedMotion();
    const progress = this.flashProgress(now);
    this.pulseLayers = this.draped
      ? buildPulseLayers(this.draped, {
          hidden: this.scene.hidden,
          opacity: this.opacity,
          palette: FEATURE_PALETTE[this.mode],
          status: this.scene.status,
          pulse: still ? STILL_PHASE : (now % HOLD_PULSE_MS) / HOLD_PULSE_MS,
          flash:
            this.scene.flash && progress !== null
              ? { id: this.scene.flash.id, progress: still ? STILL_PHASE : progress }
              : null,
        })
      : [];
    this.lastPulseAt = now;
    this.commit();
  }

  private needsFrames(now: number): boolean {
    if (!this.draped || !this.visible() || reducedMotion()) return false;
    return this.flashProgress(now) !== null || hasHeldLift(this.draped, this.scene.status);
  }

  /** Runs the ring frames while a lift is on hold or flashing, and stops on its own when none is. */
  private animate() {
    if (this.frame !== undefined || !this.needsFrames(performance.now())) return;
    const tick = (now: number) => {
      this.frame = undefined;
      if (this.removed) return;
      const running = this.needsFrames(now);
      if (!running || now - this.lastPulseAt >= PULSE_FRAME_MS) this.renderPulse(now);
      if (running) this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  private handleHover(info: PickingInfo) {
    const camera = this.cameras.pick(info);
    if (camera) {
      this.clearHover();
      this.hoveringCamera = true;
      this.map.getCanvas().style.cursor = "pointer";
      this.handlers.onCameraHover({ marker: camera, x: info.x, y: info.y });
      return;
    }
    if (this.hoveringCamera) {
      this.hoveringCamera = false;
      this.map.getCanvas().style.cursor = "";
      this.handlers.onCameraHover(null);
    }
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
