"use client";

import "maplibre-gl/dist/maplibre-gl.css";

import type { Camera } from "@firstchair/adapters";
import { OPENSKIDATA_ATTRIBUTION, type FeatureCollection } from "@firstchair/geo";
import type { Resort } from "@firstchair/resorts";
import {
  AttributionControl,
  getVersion,
  Map as MapLibreMap,
  setWorkerUrl,
  type GeoJSONSource,
  type PaddingOptions,
} from "maplibre-gl";
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";

import { MapControls, type DevInfo } from "@/components/map/map-controls";
import { MapStatusOverlay, type MapStatus, type TileErrors } from "@/components/map/map-status";
import { trailClearings, treePattern } from "@/lib/map/alpine";
import type { CameraMarker, CameraScene } from "@/lib/map/camera-billboards";
import {
  CAMERA_MOUNT_M,
  cameraFov,
  lookThroughCamera,
  lookThroughPitch,
  type Insets,
} from "@/lib/map/camera-geometry";
import { CameraTravel, type TravelOptions, type TravelOutcome } from "@/lib/map/camera-travel";
import { contourTileUrl } from "@/lib/map/contours";
import {
  FeatureOverlay,
  type CameraHover,
  type FeatureHover,
  type FeatureScene,
  type WindScene,
} from "@/lib/map/feature-overlay";
import { RESORT_REVEAL, type Reveal, type TravelPlan } from "@/lib/map/fly-in";
import { GlobeMarkers, type MarkerHover } from "@/lib/map/globe-markers";
import { flyInTiles, interleave, prefetchUrls, tileUrls } from "@/lib/map/tile-prefetch";
import type { LayerKey } from "@/lib/map/layer-state";
import {
  FLY_MAX_DURATION_MS,
  headingLabel,
  poseKey,
  toPose,
  type CameraPose,
} from "@/lib/map/pose";
import { mapProviderEnv, resolveMapProviders } from "@/lib/map/providers";
import type { ResortFeature, ResortFeatures } from "@/lib/map/resort-features";
import type { SnowScene } from "@/lib/map/snow-tint";
import {
  backgroundFor,
  buildTerrainStyle,
  hillshadeFor,
  imageryPaint,
  LAYER,
  lightForSun,
  modeVisibility,
  skyFor,
  SOURCE,
  TERRAIN_EXAGGERATION,
  terrainSpec,
  TREE_PATTERN,
} from "@/lib/map/style";
import type { SunPosition } from "@/lib/map/sun";
import { DEFAULT_VIEW_MODE, VIEW_MODE_FADE_MS, type ViewMode } from "@/lib/map/view-mode";
import type { LiveStatusIndex } from "@/lib/status/live";
import { cn } from "@/lib/utils";

export type FlyToOptions = {
  /** Milliseconds. Defaults to a speed-based duration capped at FLY_MAX_DURATION_MS. */
  duration?: number;
  /** false jumps straight to the pose. */
  animate?: boolean;
};

export type MountainMapHandle = {
  flyTo(pose: CameraPose, opts?: FlyToOptions): void;
  getPose(): CameraPose | null;
  resetNorth(): void;
  /** Plays a multi-leg move with its terrain, overlay, and marker fades. Supersedes a move already in flight. */
  travel(plan: TravelPlan, opts: TravelOptions): Promise<TravelOutcome>;
  /** Eases the fades to `target` where the camera stands, e.g. after a move is interrupted. */
  fadeReveal(target: Partial<Reveal>, durationMs: number): void;
  /** Eases the camera's padding back to the `padding` prop, if a move left it elsewhere. */
  syncPadding(): void;
  /** Warms the HTTP cache with the imagery and terrain tiles a dive onto `target` will need. Returns a cancel. */
  prefetchTiles(target: CameraPose, fromZoom: number): () => void;
  /** Asks for another look, e.g. from Jarvis. The owner of the `viewMode` prop decides; the camera stays put. */
  setViewMode(mode: ViewMode): void;
  getViewMode(): ViewMode;
  /** Shades modeled snow onto the terrain, or clears it. Cheap enough to call on every timeline frame. */
  setSnow(scene: SnowScene | null): void;
  /** Flows wind particles and badges lifts at risk, or clears both. Cheap enough to call on every timeline frame. */
  setWind(scene: WindScene | null): void;
  /** Calls `listener` with the map's bearing in degrees now and whenever it rotates. Returns an unsubscribe. */
  onBearing(listener: (bearing: number) => void): () => void;
  /** Calls `listener` with where each camera billboard stands on screen, now and whenever that changes. */
  trackCameras(listener: (markers: CameraMarker[]) => void): () => void;
  /**
   * Swings the map's camera into a webcam's spot, looking along its bearing with the pitch its field of view implies,
   * on true-scale terrain so the skyline matches the webcam's. Resolves true once there, false if superseded first.
   */
  lookThrough(camera: Camera, frameAspect: number): Promise<boolean>;
  /** Puts the terrain back to the user's exaggeration after `lookThrough`; the caller moves the camera. */
  endLookThrough(): void;
  /** The canvas size, the camera's padding, and its vertical field of view, for lining a frame up with the map. */
  getViewGeometry(): ViewGeometry | null;
  /** Opens a resort webcam on the map, looking through it when it has a bearing. False for an unknown camera. */
  showCamera(cameraId: string): boolean;
};

export type ViewGeometry = {
  width: number;
  height: number;
  padding: Insets;
  verticalFov: number;
};

export type GlobeMarkersConfig = {
  resorts: readonly Resort[];
  onHover: (hover: MarkerHover | null) => void;
  onSelect: (slug: string) => void;
};

const OUTLINE_SOURCE = "resort-area";
const NO_HIDDEN_LAYERS: ReadonlySet<LayerKey> = new Set();
const OUTLINE_LAYERS = ["resort-area-glow", "resort-area-line"] as const;
const OUTLINE_OPACITY = [0.12, 0.45] as const;
/** Steps of the terrain fade; each step rebuilds MapLibre's terrain, so it is not done every frame. */
const TERRAIN_STEPS = 20;
/** The swing into a webcam, and the terrain easing to true scale over the same time. */
const LOOK_THROUGH_MS = 2400;
const DEV = process.env.NODE_ENV === "development";

const providers = resolveMapProviders(mapProviderEnv());

type PaintEntry = [
  Parameters<MapLibreMap["setPaintProperty"]>[1],
  Parameters<MapLibreMap["setPaintProperty"]>[2],
];

const paintEntries = (paint: object) => Object.entries(paint) as PaintEntry[];

const cameraPose = (map: MapLibreMap): CameraPose =>
  toPose({
    center: map.getCenter(),
    zoom: map.getZoom(),
    pitch: map.getPitch(),
    bearing: map.getBearing(),
  });

const fullPadding = (p: Partial<PaddingOptions>): PaddingOptions => ({
  top: p.top ?? 0,
  right: p.right ?? 0,
  bottom: p.bottom ?? 0,
  left: p.left ?? 0,
});

function tileErrorKind(sourceId: string | undefined): keyof Omit<TileErrors, "key"> | undefined {
  if (sourceId === SOURCE.imagery) return "imagery";
  if (sourceId === SOURCE.terrain || sourceId === SOURCE.hillshade) return "terrain";
  return undefined;
}

const samePadding = (a: PaddingOptions, b: PaddingOptions) =>
  a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Copies the frame MapLibre just drew onto `target`. Only valid inside a `render` handler: without
 * preserveDrawingBuffer, the WebGL canvas is blank once the browser has composited it.
 */
function snapshotFrame(map: MapLibreMap, target: HTMLCanvasElement) {
  const source = map.getCanvas();
  target.width = source.width;
  target.height = source.height;
  target.getContext("2d")?.drawImage(source, 0, 0);
  target.style.transition = "none";
  target.style.opacity = "1";
}

function fadeOut(target: HTMLCanvasElement) {
  requestAnimationFrame(() => {
    target.style.transition = `opacity ${VIEW_MODE_FADE_MS}ms ease-out`;
    target.style.opacity = "0";
  });
}

function addTreePattern(map: MapLibreMap) {
  if (map.hasImage(TREE_PATTERN)) return;
  const pixelRatio = window.devicePixelRatio >= 2 ? 2 : 1;
  map.addImage(TREE_PATTERN, treePattern({ scale: pixelRatio }), { pixelRatio });
}

function setTrails(map: MapLibreMap, features: ResortFeatures | null) {
  // The clearings are structurally GeoJSON; MapLibre types it with @types/geojson.
  const data = trailClearings(features) as unknown as Parameters<GeoJSONSource["setData"]>[0];
  map.getSource<GeoJSONSource>(SOURCE.trails)?.setData(data);
}

function setOutlineOpacity(map: MapLibreMap, fade: number) {
  OUTLINE_LAYERS.forEach((id, i) => {
    if (map.getLayer(id)) map.setPaintProperty(id, "line-opacity", OUTLINE_OPACITY[i]! * fade);
  });
}

function setOutline(map: MapLibreMap, outline: FeatureCollection<unknown> | null | undefined) {
  const source = map.getSource<GeoJSONSource>(OUTLINE_SOURCE);
  if (!outline || outline.features.length === 0) {
    for (const id of OUTLINE_LAYERS) if (map.getLayer(id)) map.removeLayer(id);
    if (source) map.removeSource(OUTLINE_SOURCE);
    return;
  }
  // @firstchair/geo's FeatureCollection is structurally GeoJSON; MapLibre types it with @types/geojson.
  const data = outline as unknown as Parameters<GeoJSONSource["setData"]>[0];
  if (source) {
    source.setData(data);
    return;
  }
  map.addSource(OUTLINE_SOURCE, {
    type: "geojson",
    data,
    attribution: OPENSKIDATA_ATTRIBUTION.html,
  });
  map.addLayer({
    id: OUTLINE_LAYERS[0],
    type: "line",
    source: OUTLINE_SOURCE,
    paint: {
      "line-color": "#26b5ce",
      "line-width": 6,
      "line-opacity": OUTLINE_OPACITY[0],
      "line-opacity-transition": { duration: 0 },
      "line-blur": 4,
    },
  });
  map.addLayer({
    id: OUTLINE_LAYERS[1],
    type: "line",
    source: OUTLINE_SOURCE,
    paint: {
      "line-color": "#26b5ce",
      "line-width": 1,
      "line-opacity": OUTLINE_OPACITY[1],
      "line-opacity-transition": { duration: 0 },
    },
  });
}

/**
 * The world in 3D: satellite imagery on raster-dem terrain with a sun-lit sky, on a globe that flattens as the camera
 * comes down to a mountain. Opens on `pose`, and the crosshair returns to it; moves between views go through the
 * handle's `travel`. Drag to pan, right-drag (or Ctrl+drag, two fingers) to rotate and pitch, scroll to zoom.
 * Runs and lifts draw on the terrain when `features` is given; hover and click report back by feature. With
 * `markers`, every resort shows as a point on the globe. `viewMode` swaps the satellite for a wireframe or a painted
 * trail map on the same camera.
 */
export function MountainMap({
  pose,
  sun,
  outline,
  features = null,
  hiddenLayers = NO_HIDDEN_LAYERS,
  selectedId = null,
  liveStatus = null,
  flash = null,
  onFeatureHover,
  onFeatureClick,
  cameras = null,
  onCameraHover,
  onCameraClick,
  onShowCamera,
  onPoseChange,
  markers,
  initialReveal = RESORT_REVEAL,
  viewMode = DEFAULT_VIEW_MODE,
  onViewModeChange,
  showControls = true,
  padding,
  ref,
  label,
  className,
  controlsClassName,
}: {
  /** Where the camera opens, and where the crosshair takes it back to. */
  pose: CameraPose;
  sun: SunPosition;
  /** Ski area outline from @firstchair/geo, drawn on the terrain when available. */
  outline?: FeatureCollection<unknown> | null;
  /** The resort's runs and lifts from useResortFeatures. */
  features?: ResortFeatures | null;
  hiddenLayers?: ReadonlySet<LayerKey>;
  /** Stable id of the feature to outline as selected. */
  selectedId?: string | null;
  /** Live status from useResortStatus; colors lifts and runs of the same resort. */
  liveStatus?: LiveStatusIndex | null;
  /** A lift to ring at its bottom station. Pass a new object to ring it again. */
  flash?: { id: string } | null;
  /** Fires on every pointer move over a run or lift, and with null when the pointer leaves one. */
  onFeatureHover?: (hover: FeatureHover | null) => void;
  /** Fires on click with the run or lift under the pointer, or null for empty map. */
  onFeatureClick?: (feature: ResortFeature | null) => void;
  /** The resort's webcams as billboards. Pass the same object while nothing changed. */
  cameras?: CameraScene | null;
  /** Fires on every pointer move over a camera billboard, and with null when the pointer leaves one. */
  onCameraHover?: (hover: CameraHover | null) => void;
  onCameraClick?: (marker: CameraMarker) => void;
  /** Answers the handle's showCamera; the owner of the camera state opens it. */
  onShowCamera?: (cameraId: string) => boolean;
  /** Fires when the camera comes to rest. */
  onPoseChange?: (pose: CameraPose) => void;
  /** Resorts to mark on the globe. Read once, when the map is created. */
  markers?: GlobeMarkersConfig;
  /** Terrain, overlay, and marker fades the map opens with. Moves change them afterwards. */
  initialReveal?: Reveal;
  /** The look to draw. Changing it crossfades in place, keeping the camera, selection, and hover. */
  viewMode?: ViewMode;
  /** Fires when the handle's setViewMode asks for a look. */
  onViewModeChange?: (mode: ViewMode) => void;
  showControls?: boolean;
  /** Pixels of HUD covering each edge; poses center in the rest of the view. */
  padding?: Partial<PaddingOptions>;
  ref?: Ref<MountainMapHandle>;
  label: string;
  className?: string;
  /** Placement of the compass cluster, so it clears the surrounding HUD. */
  controlsClassName?: string;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const styleReady = useRef(false);
  const appliedOutline = useRef<FeatureCollection<unknown> | null | undefined>(undefined);
  const overlayRef = useRef<FeatureOverlay | null>(null);
  const snowRef = useRef<SnowScene | null>(null);
  const windRef = useRef<WindScene | null>(null);
  const bearingListeners = useRef(new Set<(bearing: number) => void>());
  const cameraListeners = useRef(new Set<(markers: CameraMarker[]) => void>());
  const cameraMarkers = useRef<CameraMarker[]>([]);
  /** Terrain exaggeration that stands in for the user's while looking through a webcam. */
  const exaggerationOverride = useRef<number | null>(null);
  const exaggerationFrame = useRef<number | undefined>(undefined);
  const lookThroughToken = useRef(0);
  const markersRef = useRef<GlobeMarkers | null>(null);
  const travelRef = useRef<CameraTravel | null>(null);
  const revealRef = useRef<Reveal>(initialReveal);
  const needleRef = useRef<HTMLSpanElement>(null);
  const headingRef = useRef<HTMLSpanElement>(null);
  const fadeRef = useRef<HTMLCanvasElement>(null);
  const framesRef = useRef(0);
  /** The look MapLibre and deck.gl are drawing, which trails `viewMode` until the old frame is captured. */
  const appliedMode = useRef<ViewMode>(viewMode);
  const fadePending = useRef(false);
  const appliedTrails = useRef<ResortFeatures | null | undefined>(undefined);

  const key = poseKey(pose);
  const latest = useRef({
    pose,
    key,
    sun,
    outline,
    scene: {
      features,
      hidden: hiddenLayers,
      selectedId,
      status: liveStatus,
      flash,
    } satisfies FeatureScene,
    onFeatureHover,
    onFeatureClick,
    cameras,
    onCameraHover,
    onCameraClick,
    onShowCamera,
    onPoseChange,
    markers,
    viewMode,
    onViewModeChange,
    padding,
    exaggeration: TERRAIN_EXAGGERATION,
  });
  const [status, setStatus] = useState<MapStatus>("loading");
  const [tileErrors, setTileErrors] = useState<TileErrors>({ key, imagery: 0, terrain: 0 });
  const [exaggeration, setExaggeration] = useState(TERRAIN_EXAGGERATION);
  const [livePose, setLivePose] = useState<CameraPose>(pose);
  /** Bumped to rebuild the map after a WebGL context restore; MapLibre's in-place restore corrupts terrain. */
  const [generation, setGeneration] = useState(0);
  const resumeFrom = useRef<CameraPose | null>(null);

  useEffect(() => {
    latest.current = {
      ...latest.current,
      pose,
      key,
      sun,
      outline,
      scene: { features, hidden: hiddenLayers, selectedId, status: liveStatus, flash },
      onFeatureHover,
      onFeatureClick,
      cameras,
      onCameraHover,
      onCameraClick,
      onShowCamera,
      onPoseChange,
      markers,
      viewMode,
      onViewModeChange,
      padding,
      exaggeration,
    };
  });

  /** The terrain at the user's exaggeration scaled by the fly-in's terrain fade, in coarse steps. */
  const applyTerrain = useCallback((map: MapLibreMap) => {
    if (!styleReady.current) return;
    const step = Math.round(revealRef.current.terrain * TERRAIN_STEPS) / TERRAIN_STEPS;
    const base = exaggerationOverride.current ?? latest.current.exaggeration;
    const x = Math.round(base * step * 1000) / 1000;
    if (map.getTerrain()?.exaggeration !== x) map.setTerrain(terrainSpec(x));
  }, []);

  /** Eases the terrain to `to`, or back to the user's exaggeration for null, in TERRAIN_STEPS-sized steps. */
  const easeExaggeration = useCallback(
    (map: MapLibreMap, to: number | null, durationMs: number) => {
      if (exaggerationFrame.current !== undefined) cancelAnimationFrame(exaggerationFrame.current);
      exaggerationFrame.current = undefined;
      const from = exaggerationOverride.current ?? latest.current.exaggeration;
      const target = () => to ?? latest.current.exaggeration;
      const startedAt = performance.now();
      const tick = () => {
        exaggerationFrame.current = undefined;
        const t = durationMs > 0 ? Math.min(1, (performance.now() - startedAt) / durationMs) : 1;
        const eased = t * t * (3 - 2 * t);
        exaggerationOverride.current =
          t === 1 && to === null
            ? null
            : Math.round((from + (target() - from) * eased) * TERRAIN_STEPS) / TERRAIN_STEPS;
        applyTerrain(map);
        if (t < 1) exaggerationFrame.current = requestAnimationFrame(tick);
      };
      tick();
    },
    [applyTerrain],
  );

  const applyReveal = useCallback(
    (map: MapLibreMap, next: Reveal) => {
      const prev = revealRef.current;
      revealRef.current = next;
      applyTerrain(map);
      overlayRef.current?.setOpacity(next.overlay);
      markersRef.current?.setOpacity(next.markers);
      if (styleReady.current && next.overlay !== prev.overlay) setOutlineOpacity(map, next.overlay);
      // Runs were draped on the terrain as it stood mid-rise; place them on the finished surface right away.
      if (next.terrain === 1 && prev.terrain < 1) overlayRef.current?.redrapeNow();
    },
    [applyTerrain],
  );

  const applyDynamic = useCallback(
    (map: MapLibreMap) => {
      if (!styleReady.current) return;
      const { sun: s, outline: o, scene } = latest.current;
      const mode = appliedMode.current;
      map.setSky(skyFor(mode, s));
      map.setLight(lightForSun(s));
      map.setPaintProperty(LAYER.background, "background-color", backgroundFor(mode));
      for (const [id, visibility] of modeVisibility(mode)) {
        if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", visibility);
      }
      for (const [prop, value] of paintEntries(imageryPaint(s)))
        map.setPaintProperty(LAYER.imagery, prop, value);
      for (const [prop, value] of paintEntries(hillshadeFor(mode, s)))
        map.setPaintProperty(LAYER.hillshade, prop, value);
      applyTerrain(map);
      if (appliedOutline.current !== o) {
        setOutline(map, o);
        setOutlineOpacity(map, revealRef.current.overlay);
        appliedOutline.current = o;
      }
      if (appliedTrails.current !== scene.features) {
        setTrails(map, scene.features);
        appliedTrails.current = scene.features;
      }
    },
    [applyTerrain],
  );

  /**
   * Brings the drawn look in line with `viewMode`. Animated, the frame on screen is captured first and faded out over
   * the new look, so every layer (sky, imagery, deck.gl) crossfades together without rebuilding anything.
   */
  const syncViewMode = useCallback(
    (map: MapLibreMap, animate: boolean) => {
      const commit = () => {
        const mode = latest.current.viewMode;
        if (appliedMode.current === mode) return false;
        appliedMode.current = mode;
        applyDynamic(map);
        overlayRef.current?.setMode(mode);
        return true;
      };
      const fade = fadeRef.current;
      if (!animate || !fade || !styleReady.current) {
        commit();
        return;
      }
      // A capture is already waiting on the next frame, and it commits whatever mode is latest by then.
      if (fadePending.current) return;
      if (appliedMode.current === latest.current.viewMode) return;
      fadePending.current = true;
      map.once("render", () => {
        fadePending.current = false;
        snapshotFrame(map, fade);
        if (commit()) fadeOut(fade);
        else fade.style.opacity = "0";
      });
      map.triggerRepaint();
    },
    [applyDynamic],
  );

  const syncCompass = useCallback((map: MapLibreMap) => {
    const bearing = map.getBearing();
    if (needleRef.current) needleRef.current.style.transform = `rotate(${-bearing}deg)`;
    if (headingRef.current) headingRef.current.textContent = headingLabel(bearing);
    for (const listener of bearingListeners.current) listener(bearing);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const initial = latest.current;
    const start = resumeFrom.current ?? initial.pose;
    resumeFrom.current = null;

    setWorkerUrl(`/maplibre-gl-worker.mjs?v=${getVersion()}`);
    appliedMode.current = initial.viewMode;
    fadePending.current = false;
    appliedTrails.current = undefined;
    let map: MapLibreMap;
    try {
      map = new MapLibreMap({
        container,
        style: buildTerrainStyle({
          providers,
          sun: initial.sun,
          exaggeration: initial.exaggeration * revealRef.current.terrain,
          mode: initial.viewMode,
          contourTiles: contourTileUrl(providers.terrain),
        }),
        center: start.center,
        zoom: start.zoom,
        pitch: start.pitch,
        bearing: start.bearing,
        maxPitch: 85,
        attributionControl: false,
      });
    } catch {
      // MapLibre throws from its constructor when WebGL can't start; this is the only place to learn that.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStatus("unsupported");
      return;
    }
    mapRef.current = map;
    if (initial.padding) map.setPadding(fullPadding(initial.padding));
    map.addControl(new AttributionControl({ compact: true }), "bottom-right");

    map.on("style.load", () => {
      styleReady.current = true;
      appliedOutline.current = undefined;
      appliedTrails.current = undefined;
      applyDynamic(map);
      syncViewMode(map, false);
    });
    map.setMissingStyleImageResolver((id) => {
      if (id === TREE_PATTERN) addTreePattern(map);
    });
    map.on("load", () => setStatus("ready"));
    const overlay = new FeatureOverlay(map, SOURCE.terrain, providers.terrain, {
      onHover: (hover) => latest.current.onFeatureHover?.(hover),
      onClick: (feature) => latest.current.onFeatureClick?.(feature),
      onCameraHover: (hover) => latest.current.onCameraHover?.(hover),
      onCameraClick: (marker) => latest.current.onCameraClick?.(marker),
      onCameraMarkers: (markers) => {
        cameraMarkers.current = markers;
        for (const listener of cameraListeners.current) listener(markers);
      },
    });
    overlay.setOpacity(revealRef.current.overlay);
    overlay.setMode(appliedMode.current);
    overlay.setScene(latest.current.scene);
    overlay.setSnow(snowRef.current);
    overlay.setWind(windRef.current);
    overlay.setCameras(latest.current.cameras);
    overlayRef.current = overlay;
    const markerConfig = initial.markers;
    const globeMarkers = markerConfig
      ? new GlobeMarkers(
          map,
          markerConfig.resorts,
          {
            onHover: (hover) => latest.current.markers?.onHover(hover),
            onSelect: (slug) => latest.current.markers?.onSelect(slug),
          },
          revealRef.current.markers,
        )
      : null;
    markersRef.current = globeMarkers;
    const travel = new CameraTravel(map, {
      get: () => revealRef.current,
      set: (next) => applyReveal(map, next),
    });
    travelRef.current = travel;
    map.on("rotate", () => syncCompass(map));
    map.on("render", () => {
      framesRef.current += 1;
    });
    map.on("moveend", () => {
      const p = cameraPose(map);
      setLivePose(p);
      latest.current.onPoseChange?.(p);
    });
    // A listener here also keeps MapLibre from logging tile failures to the console.
    map.on("error", (e) => {
      const kind = tileErrorKind((e as { sourceId?: string }).sourceId);
      if (kind) {
        const k = latest.current.key;
        setTileErrors((prev) =>
          prev.key === k
            ? { ...prev, [kind]: prev[kind] + 1 }
            : { key: k, imagery: 0, terrain: 0, [kind]: 1 },
        );
      } else if (DEV) {
        console.warn("[MountainMap]", e.error?.message);
      }
    });
    map.on("webglcontextlost", () => {
      styleReady.current = false;
      resumeFrom.current = cameraPose(map);
      setStatus("context-lost");
    });
    let removed = false;
    const teardown = () => {
      if (removed) return;
      removed = true;
      styleReady.current = false;
      mapRef.current = null;
      if (exaggerationFrame.current !== undefined) cancelAnimationFrame(exaggerationFrame.current);
      exaggerationFrame.current = undefined;
      travel.destroy();
      travelRef.current = null;
      globeMarkers?.destroy();
      markersRef.current = null;
      overlay.destroy();
      overlayRef.current = null;
      map.remove();
    };
    map.on("webglcontextrestored", () => {
      // Tear down before MapLibre renders a frame with objects from the dead context.
      teardown();
      setStatus("loading");
      setGeneration((g) => g + 1);
    });
    syncCompass(map);

    return teardown;
  }, [applyDynamic, applyReveal, syncCompass, syncViewMode, generation]);

  const flyTo = useCallback((target: CameraPose, opts: FlyToOptions = {}) => {
    const map = mapRef.current;
    if (!map) return;
    const camera = {
      center: target.center,
      zoom: target.zoom,
      pitch: target.pitch,
      bearing: target.bearing,
    };
    if (opts.animate === false) {
      map.jumpTo(camera);
      return;
    }
    map.flyTo({
      ...camera,
      curve: 1.6,
      speed: 1.1,
      maxDuration: FLY_MAX_DURATION_MS,
      ...(opts.duration !== undefined ? { duration: opts.duration } : {}),
    });
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (map) applyDynamic(map);
  }, [sun, outline, features, exaggeration, applyDynamic]);

  useEffect(() => {
    const map = mapRef.current;
    if (map) syncViewMode(map, !prefersReducedMotion());
  }, [viewMode, syncViewMode]);

  useEffect(() => {
    overlayRef.current?.setScene(latest.current.scene);
  }, [features, hiddenLayers, selectedId, liveStatus, flash]);

  useEffect(() => {
    overlayRef.current?.setCameras(cameras);
  }, [cameras]);

  const lookThrough = useCallback(
    (camera: Camera, frameAspect: number): Promise<boolean> => {
      const map = mapRef.current;
      const bearing = camera.bearing;
      if (!map || bearing === undefined) return Promise.resolve(false);
      const token = ++lookThroughToken.current;
      // queryTerrainElevation reads the drawn, exaggerated surface; the view is solved on true scale, which the
      // terrain eases to while the camera swings in.
      const drawnScale = map.getTerrain()?.exaggeration ?? 1;
      const groundAt = (lng: number, lat: number) => {
        if (!map.getTerrain()) return null;
        const drawn = map.queryTerrainElevation([lng, lat]);
        return drawn === null || drawn === 0 ? null : drawn / drawnScale;
      };
      const [lng, lat, registered] = camera.position;
      const view = lookThroughCamera({
        lng,
        lat,
        altitudeM: Math.max(registered, groundAt(lng, lat) ?? registered) + CAMERA_MOUNT_M,
        bearing,
        pitch: lookThroughPitch(cameraFov(camera), frameAspect),
        groundAt,
        viewportHeightPx: map.getCanvas().clientHeight,
        verticalFovDeg: map.getVerticalFieldOfView(),
      });
      const target = {
        center: view.center,
        zoom: view.zoom,
        pitch: view.pitch,
        bearing: view.bearing,
      };
      const instant = prefersReducedMotion();
      easeExaggeration(map, 1, instant ? 0 : LOOK_THROUGH_MS);
      return new Promise((resolve) => {
        map.stop();
        map.once("moveend", () => resolve(token === lookThroughToken.current));
        if (instant) map.jumpTo(target);
        else map.flyTo({ ...target, curve: 1.2, duration: LOOK_THROUGH_MS, essential: true });
      });
    },
    [easeExaggeration],
  );

  const syncPadding = useCallback(() => {
    const map = mapRef.current;
    const p = latest.current.padding;
    if (!map || !p || travelRef.current?.traveling) return;
    const next = fullPadding(p);
    if (!samePadding(next, map.getPadding())) map.easeTo({ padding: next, duration: 300 });
  }, []);

  const paddingKey = padding ? JSON.stringify(fullPadding(padding)) : "";
  useEffect(syncPadding, [paddingKey, syncPadding]);

  useImperativeHandle(
    ref,
    () => ({
      flyTo,
      getPose: () => (mapRef.current ? cameraPose(mapRef.current) : null),
      resetNorth: () => mapRef.current?.easeTo({ bearing: 0, duration: 600 }),
      travel: (plan, opts) => travelRef.current?.run(plan, opts) ?? Promise.resolve("superseded"),
      fadeReveal: (target, durationMs) => travelRef.current?.fade(target, durationMs),
      syncPadding,
      prefetchTiles: (target, fromZoom) => {
        const controller = new AbortController();
        const urls = interleave(
          [providers.imagery, providers.terrain].map((source) =>
            tileUrls(source, flyInTiles(target, source, fromZoom)),
          ),
        );
        void prefetchUrls(urls, { signal: controller.signal });
        return () => controller.abort();
      },
      setViewMode: (mode) => latest.current.onViewModeChange?.(mode),
      getViewMode: () => latest.current.viewMode,
      setSnow: (scene) => {
        snowRef.current = scene;
        overlayRef.current?.setSnow(scene);
      },
      setWind: (scene) => {
        windRef.current = scene;
        overlayRef.current?.setWind(scene);
      },
      onBearing: (listener) => {
        const listeners = bearingListeners.current;
        listeners.add(listener);
        listener(mapRef.current?.getBearing() ?? 0);
        return () => listeners.delete(listener);
      },
      trackCameras: (listener) => {
        const listeners = cameraListeners.current;
        listeners.add(listener);
        listener(cameraMarkers.current);
        return () => listeners.delete(listener);
      },
      lookThrough,
      endLookThrough: () => {
        lookThroughToken.current += 1;
        const map = mapRef.current;
        if (map && exaggerationOverride.current !== null) {
          easeExaggeration(map, null, prefersReducedMotion() ? 0 : LOOK_THROUGH_MS / 2);
        }
      },
      getViewGeometry: () => {
        const map = mapRef.current;
        if (!map) return null;
        const canvas = map.getCanvas();
        const p = map.getPadding();
        return {
          width: canvas.clientWidth,
          height: canvas.clientHeight,
          padding: {
            top: p.top ?? 0,
            right: p.right ?? 0,
            bottom: p.bottom ?? 0,
            left: p.left ?? 0,
          },
          verticalFov: map.getVerticalFieldOfView(),
        };
      },
      showCamera: (cameraId) => latest.current.onShowCamera?.(cameraId) ?? false,
    }),
    [flyTo, syncPadding, lookThrough, easeExaggeration],
  );

  const devInfo: DevInfo | undefined = DEV
    ? {
        pose: livePose,
        exaggeration,
        setExaggeration,
        framesRef,
        providers: `${providers.imagery.label} · ${providers.terrain.label}`,
        warnings: providers.warnings,
      }
    : undefined;

  return (
    <div
      className={cn("mountain-map relative h-full w-full overflow-hidden bg-background", className)}
    >
      <div
        ref={containerRef}
        role="region"
        aria-label={label}
        aria-roledescription="3D map"
        // maplibre-gl.css (unlayered) forces position: relative on this element, so size it without inset.
        className="h-full w-full"
      />
      <canvas
        ref={fadeRef}
        aria-hidden
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
      />
      <MapStatusOverlay
        status={status}
        tileErrors={tileErrors.key === key ? tileErrors : undefined}
      />
      {status === "unsupported" || !showControls ? null : (
        <MapControls
          className={controlsClassName}
          needleRef={needleRef}
          headingRef={headingRef}
          onResetNorth={() => mapRef.current?.easeTo({ bearing: 0, duration: 600 })}
          onResetView={() => flyTo(latest.current.pose, { duration: 1200 })}
          dev={devInfo}
        />
      )}
    </div>
  );
}
