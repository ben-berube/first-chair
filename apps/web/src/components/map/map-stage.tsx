"use client";

import type { Camera } from "@firstchair/adapters";
import { getResort, RESORTS, type Resort } from "@firstchair/resorts";
import type { PaddingOptions } from "maplibre-gl";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";

import { CameraHud } from "@/components/map/camera-hud";
import { createHoverStore, FeatureTooltip } from "@/components/map/feature-tooltip";
import { GlobeTooltip } from "@/components/map/globe-tooltip";
import {
  MountainMap,
  type GlobeMarkersConfig,
  type MountainMapHandle,
} from "@/components/map/mountain-map";
import { useProvideTravel, type Travel } from "@/components/map/travel-provider";
import { useCameraFocus, type CameraFocus } from "@/components/map/use-camera-focus";
import type { CameraMarker, CameraScene } from "@/lib/map/camera-billboards";
import type { CameraHover, FeatureHover, WindScene } from "@/lib/map/feature-overlay";
import {
  GLOBE_CENTER,
  GLOBE_MAX_ZOOM,
  GLOBE_REVEAL,
  globePose,
  interruptedOutcome,
  planFlyIn,
  planFlyOut,
  RESORT_REVEAL,
  type TravelPlan,
  type Viewport,
} from "@/lib/map/fly-in";
import type { MarkerHover } from "@/lib/map/globe-markers";
import {
  parseSceneQuery,
  toggleLayer,
  writeViewParam,
  type LayerKey,
  type WindPreference,
} from "@/lib/map/layer-state";
import type { CameraPose } from "@/lib/map/pose";
import { useResortCameras, type ResortCamerasState } from "@/lib/cameras/use-resort-cameras";
import { liftBottom, type ResortFeature } from "@/lib/map/resort-features";
import { sunPosition, type SunPosition } from "@/lib/map/sun";
import { useResortFeatures, type ResortFeaturesState } from "@/lib/map/use-resort-features";
import { useSceneQuery } from "@/lib/map/use-scene-query";
import { DEFAULT_VIEW_MODE, viewModeHotkey, type ViewMode } from "@/lib/map/view-mode";
import { resortHref } from "@/lib/resorts";
import { useResortStatus, type ResortStatusState } from "@/lib/status/use-resort-status";
import { timelineStore } from "@/lib/timeline/store";
import { useTimelineUrl } from "@/lib/timeline/use-timeline";
import { cn } from "@/lib/utils";
import { useResortWeather, type ResortWeatherState } from "@/lib/weather/use-resort-weather";
import { useWindOverlay, type WindOverlay } from "@/lib/wind/use-wind-overlay";

const MountainMapContext = createContext<RefObject<MountainMapHandle | null> | null>(null);

/** The live map's handle, for anything on a resort page that needs to drive the camera (Jarvis, cams, panels). */
export function useMountainMap(): RefObject<MountainMapHandle | null> {
  const ctx = useContext(MountainMapContext);
  if (!ctx) throw new Error("useMountainMap must be used inside MapStage");
  return ctx;
}

export type ResortScene = {
  features: ResortFeaturesState;
  hidden: ReadonlySet<LayerKey>;
  toggleLayer: (key: LayerKey) => void;
  /** The run or lift pinned in the left rail. */
  selected: ResortFeature | null;
  select: (id: string | null) => void;
  /** The map's look, kept in `?view=`. */
  viewMode: ViewMode;
  setViewMode: (mode: ViewMode) => void;
  /** Live lift, trail, and snow status, polled while the page is visible. */
  status: ResortStatusState;
  /** Hourly weather at base, mid, and summit over the timeline window, with the snow model built from it. */
  weather: ResortWeatherState;
  /** The resort's webcam registry. */
  cameras: ResortCamerasState;
  /** The open webcam, and looking through it. */
  cameraFocus: CameraFocus;
  /** Flies to a lift's bottom station, pins it, and rings it. */
  focusLift: (id: string) => void;
  /** The wind layer: whether it shows, what auto would pick, and the model behind it. */
  wind: WindOverlay;
  /** Chooses the wind layer on or off, kept in `?wind=`, or hands it back to the weather with "auto". */
  setWindPreference: (preference: WindPreference) => void;
};

const ResortSceneContext = createContext<ResortScene | null>(null);

/** Runs, lifts, live status, layer toggles, and the pinned feature for the resort on screen. */
export function useResortScene(): ResortScene {
  const ctx = useContext(ResortSceneContext);
  if (!ctx) throw new Error("useResortScene must be used inside MapStage on a resort page");
  return ctx;
}

type View = { kind: "globe" } | { kind: "resort"; resort: Resort };

const GLOBE_VIEW: View = { kind: "globe" };

/** The view a path shows: the globe at `/`, a resort at `/r/[slug]`, nothing for an unknown slug. */
function viewForPath(pathname: string): View | null {
  if (pathname === "/") return GLOBE_VIEW;
  const slug = /^\/r\/([^/]+)\/?$/.exec(pathname)?.[1];
  const resort = slug ? getResort(decodeURIComponent(slug)) : undefined;
  return resort ? { kind: "resort", resort } : null;
}

const viewKey = (view: View | null) =>
  view === null ? "none" : view.kind === "globe" ? "globe" : `resort:${view.resort.slug}`;

/** The globe always shows satellite; a resort opens in `mode`. */
const viewHref = (view: View, mode: ViewMode) =>
  view.kind === "globe" ? "/" : `${resortHref(view.resort.slug)}${writeViewParam("", mode)}`;

const revealFor = (view: View | null) => (view?.kind === "resort" ? RESORT_REVEAL : GLOBE_REVEAL);

/**
 * A camera move between views. `followsUrl` moves were started by the URL changing (back, forward, a link) and land
 * without navigating; the others open their page once they land. `mode` is the look drawn on the way.
 */
type Move = {
  id: number;
  to: View;
  followsUrl: boolean;
  phase: "moving" | "landed";
  mode: ViewMode;
};

const DEFAULT_VIEWPORT: Viewport = { width: 1280, height: 800 };

function readViewport(): Viewport {
  return typeof window === "undefined"
    ? DEFAULT_VIEWPORT
    : { width: window.innerWidth, height: window.innerHeight };
}

const prefersReducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const SUN_REFRESH_MS = 5 * 60_000;
const NO_POINTS: readonly { lngLat: readonly [number, number] }[] = [];
const NO_CAMERAS: readonly Camera[] = [];
/** Close enough to read a lift's bottom terminal, tilted to see up its line. */
const LIFT_FOCUS = { zoom: 15.2, pitch: 62 } as const;

/** The panels rail: `left-3` plus `w-64`, or `lg:w-80`, plus a gutter. Keep in sync with the page's aside. */
const LG_QUERY = "(min-width: 1024px)";
const RAIL_PX = { base: 12 + 256 + 12, lg: 12 + 320 + 12 };

function subscribeLg(onChange: () => void) {
  const mq = window.matchMedia(LG_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

function useRailWidth(): number {
  const lg = useSyncExternalStore(
    subscribeLg,
    () => window.matchMedia(LG_QUERY).matches,
    () => true,
  );
  return lg ? RAIL_PX.lg : RAIL_PX.base;
}

function paddingFor(view: View, railWidth: number): PaddingOptions {
  return { top: 0, right: 0, bottom: 0, left: view.kind === "resort" ? railWidth : 0 };
}

function useNow(intervalMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** The sun as it stands over `center` right now. */
function useSun(center: readonly [number, number]): SunPosition {
  const now = useNow(SUN_REFRESH_MS);
  const [lng, lat] = center;
  return useMemo(() => sunPosition(now, lat, lng), [now, lat, lng]);
}

/**
 * One map for the globe at `/` and every resort at `/r/[slug]`. Choosing a resort on the globe swings round to it and
 * dives onto its pose, and the URL changes when the camera lands; the resort page's globe button reverses that. Moving
 * between resorts flies the camera instead of rebuilding the WebGL context. Pages render their HUD on top.
 */
export function MapStage({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const route = useMemo(() => viewForPath(pathname), [pathname]);
  const routeKey = viewKey(route);

  const [committed, setCommitted] = useState<View | null>(route);
  const [move, setMove] = useState<Move | null>(null);
  const landed = move?.phase === "landed" && viewKey(move.to) === routeKey;
  const view = landed ? move.to : committed;
  const moving = move !== null && !landed;
  const heading = moving && move.to.kind === "resort" ? move.to.resort : undefined;
  const sceneResort =
    heading ??
    (route?.kind === "resort" ? route.resort : undefined) ??
    (view?.kind === "resort" ? view.resort : undefined);

  const handleRef = useRef<MountainMapHandle>(null);
  const railWidth = useRailWidth();
  const [query, setQuery] = useSceneQuery();
  const latest = useRef({ view, move, railWidth, query });
  useEffect(() => {
    latest.current = { view, move, railWidth, query };
  });
  const seq = useRef(0);
  /** Where the globe was when the camera left it, so going back reverses the trip. */
  const globeReturn = useRef<CameraPose | null>(null);
  const cancelPrefetch = useRef<(() => void) | null>(null);
  /** The last look chosen at a resort, so a trip out to the globe and into another resort keeps it. */
  const carriedMode = useRef<ViewMode>(DEFAULT_VIEW_MODE);

  const start = useCallback(
    async (to: View, followsUrl: boolean) => {
      const handle = handleRef.current;
      const from = handle?.getPose() ?? null;
      const fromView = latest.current.view;
      const id = ++seq.current;
      const mode: ViewMode =
        to.kind === "globe"
          ? DEFAULT_VIEW_MODE
          : followsUrl
            ? parseSceneQuery(window.location.search).view
            : fromView?.kind === "resort"
              ? latest.current.query.view
              : carriedMode.current;
      const href = viewHref(to, mode);
      setCommitted(fromView);
      if (!handle || !from) {
        if (!followsUrl) router.push(href);
        else {
          setCommitted(to);
          setMove(null);
        }
        return;
      }
      setMove({ id, to, followsUrl, phase: "moving", mode });
      cancelPrefetch.current?.();
      cancelPrefetch.current = null;

      if (!followsUrl) router.prefetch(href);
      const viewport = readViewport();
      let plan: TravelPlan;
      if (to.kind === "resort") {
        if (from.zoom <= GLOBE_MAX_ZOOM) globeReturn.current = from;
        cancelPrefetch.current = handle.prefetchTiles(to.resort.camera, from.zoom);
        plan = planFlyIn(from, to.resort.camera, viewport);
      } else {
        const center = fromView?.kind === "resort" ? fromView.resort.center : from.center;
        const globe = globeReturn.current ?? globePose(viewport, center);
        // The rise passes the same zooms over the same spot as a dive, and may follow a direct load that never saw them.
        cancelPrefetch.current = handle.prefetchTiles(from, globe.zoom);
        plan = planFlyOut(from, globe);
        globeReturn.current = null;
      }

      const outcome = await handle.travel(plan, {
        reducedMotion: prefersReducedMotion(),
        padding: paddingFor(to, latest.current.railWidth),
      });
      if (seq.current !== id || outcome === "superseded") return;
      if (outcome === "interrupted") {
        const settled = interruptedOutcome({
          toGlobe: to.kind === "globe",
          followsUrl,
          zoom: handle.getPose()?.zoom ?? 0,
          targetZoom: to.kind === "resort" ? to.resort.camera.zoom : 0,
        });
        if (settled === "cancel") {
          handle.fadeReveal(revealFor(fromView), 300);
          setMove(null);
          handle.syncPadding();
          return;
        }
        handle.fadeReveal(revealFor(to), 300);
      }
      setMove({ id, to, followsUrl, phase: "landed", mode });
      if (!followsUrl) router.push(href);
    },
    [router],
  );

  const travel = useMemo<Travel>(
    () => ({
      goToResort(slug) {
        const resort = getResort(slug);
        if (!resort) return;
        const { view: current, move: inFlight } = latest.current;
        const settled = !inFlight || inFlight.phase === "landed";
        if (settled && current?.kind === "resort" && current.resort.slug === slug) {
          handleRef.current?.flyTo(resort.camera, { duration: 1200 });
          return;
        }
        if (window.scrollY > 0) {
          window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "instant" : "smooth" });
        }
        void start({ kind: "resort", resort }, false);
      },
      goToGlobe() {
        const { view: current, move: inFlight } = latest.current;
        if (current?.kind === "globe" && !inFlight) return;
        void start(GLOBE_VIEW, false);
      },
    }),
    [start],
  );
  useProvideTravel(travel);

  // Back, forward, and plain links change the URL first; the camera follows.
  const followRoute = useEffectEvent(() => {
    if (!route) return;
    if (moving) {
      if (viewKey(move.to) !== routeKey) void start(route, true);
      return;
    }
    if (viewKey(view) !== routeKey) void start(route, true);
  });
  useEffect(() => followRoute(), [routeKey]);

  useEffect(() => () => cancelPrefetch.current?.(), []);

  const sun = useSun(sceneResort?.center ?? GLOBE_CENTER);
  const featuresState = useResortFeatures(sceneResort?.slug);
  const { features } = featuresState;
  const status = useResortStatus(sceneResort?.slug);
  const weather = useResortWeather(sceneResort?.slug);
  const cameras = useResortCameras(sceneResort?.slug);
  const [flash, setFlash] = useState<{ id: string } | null>(null);
  const [featureHover] = useState(() => createHoverStore<FeatureHover>());
  const [markerHover] = useState(() => createHoverStore<MarkerHover>());
  const [cameraHover] = useState(() => createHoverStore<CameraHover>());

  const atResort = view?.kind === "resort";
  const onResortRoute = route?.kind === "resort";
  const cameraList =
    (sceneResort && cameras.slug === sceneResort.slug ? cameras.data?.cameras : null) ??
    NO_CAMERAS;
  const cameraFocus = useCameraFocus(handleRef, cameraList, sceneResort?.slug ?? "");
  const camerasHidden = query.hidden.has("cameras");
  const cameraScene = useMemo<CameraScene | null>(
    () =>
      atResort && !moving && cameraList.length > 0
        ? {
            cameras: cameraList,
            hidden: camerasHidden,
            openId: cameraFocus.openId,
            lookingThroughId: cameraFocus.lookingThrough?.id ?? null,
          }
        : null,
    [atResort, moving, cameraList, camerasHidden, cameraFocus.openId, cameraFocus.lookingThrough],
  );
  const onCameraClick = useCallback(
    ({ camera, members }: CameraMarker) => {
      if (members.length > 0) cameraFocus.expand(camera.id);
      else if (cameraFocus.openId === camera.id) cameraFocus.close();
      else cameraFocus.open(camera.id);
    },
    [cameraFocus],
  );
  const viewMode: ViewMode = moving
    ? move.mode
    : atResort && onResortRoute
      ? query.view
      : DEFAULT_VIEW_MODE;
  useEffect(() => {
    if (onResortRoute) carriedMode.current = query.view;
  }, [onResortRoute, query.view]);

  const selected = (query.selected && features?.byId.get(query.selected)) || null;
  const select = useCallback(
    (id: string | null) => setQuery({ ...query, selected: id }),
    [query, setQuery],
  );
  /** Only a resort that has landed can change its look; the globe stays satellite. */
  const setViewMode = useCallback(
    (mode: ViewMode) => {
      const { view: current, move: inFlight } = latest.current;
      if (current?.kind !== "resort" || (inFlight && inFlight.phase === "moving")) return;
      carriedMode.current = mode;
      setQuery({ ...query, view: mode });
    },
    [query, setQuery],
  );
  const setWindPreference = useCallback(
    (wind: WindPreference) => setQuery({ ...query, wind }),
    [query, setQuery],
  );
  const pushWind = useCallback((next: WindScene | null) => handleRef.current?.setWind(next), []);
  const wind = useWindOverlay({
    model: atResort && weather.slug === view.resort.slug ? weather.wind : null,
    features: atResort && features?.slug === view.resort.slug ? features : null,
    points: weather.data?.points ?? NO_POINTS,
    center: atResort ? view.resort.center : null,
    timeZone: sceneResort?.timezone ?? "UTC",
    live: atResort && status.index?.slug === view.resort.slug ? status.index.byFeature : null,
    preference: onResortRoute ? query.wind : "off",
    push: pushWind,
  });
  const focusLift = useCallback(
    (id: string) => {
      const lift = features?.byId.get(id);
      if (lift?.kind !== "lift") return;
      const [lng = 0, lat = 0] = liftBottom(lift);
      const handle = handleRef.current;
      handle?.flyTo(
        { center: [lng, lat], ...LIFT_FOCUS, bearing: handle.getPose()?.bearing ?? 0 },
        prefersReducedMotion() ? { animate: false } : { duration: 1400 },
      );
      select(id);
      setFlash({ id });
    },
    [features, select],
  );
  const scene = useMemo<ResortScene>(
    () => ({
      features: featuresState,
      hidden: query.hidden,
      toggleLayer: (key) => setQuery({ ...query, hidden: toggleLayer(query.hidden, key) }),
      selected,
      select,
      viewMode,
      setViewMode,
      status,
      weather,
      cameras,
      cameraFocus,
      focusLift,
      wind,
      setWindPreference,
    }),
    [
      featuresState,
      query,
      setQuery,
      selected,
      select,
      viewMode,
      setViewMode,
      status,
      weather,
      cameras,
      cameraFocus,
      focusLift,
      wind,
      setWindPreference,
    ],
  );

  useTimelineUrl(onResortRoute ? route.resort.slug : null);
  useEffect(() => {
    if (!weather.data) return;
    timelineStore.setRange({
      from: Date.parse(weather.data.window.from),
      now: Date.now(),
      to: Date.parse(weather.data.window.to),
    });
  }, [weather.data]);

  // The tint follows the timeline frame by frame through the map's handle, so playback never re-renders React.
  const snowModel = atResort && weather.slug === view.resort.slug ? weather.snow : null;
  const snowOrigin = atResort ? view.resort.center : null;
  useEffect(() => {
    const handle = handleRef.current;
    if (!snowModel || !snowOrigin) {
      handle?.setSnow(null);
      return;
    }
    let key = "";
    const push = () => {
      const { t, range } = timelineStore.getState();
      const stops = snowModel.profileAt(t);
      const forecast = t.getTime() > range.now;
      const next = `${forecast}:${stops.map((s) => s.depthCm.toFixed(2)).join(",")}`;
      if (next === key) return;
      key = next;
      handle?.setSnow({ origin: snowOrigin, stops, forecast });
    };
    push();
    const unsubscribe = timelineStore.subscribe(push);
    return () => {
      unsubscribe();
      handle?.setSnow(null);
    };
  }, [snowModel, snowOrigin]);

  const markers = useMemo<GlobeMarkersConfig>(
    () => ({ resorts: RESORTS, onHover: markerHover.set, onSelect: travel.goToResort }),
    [markerHover, travel],
  );

  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.activeElement?.closest("[role=dialog]")) return;
      select(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, select]);

  const canSwitchMode = atResort && onResortRoute && !moving;
  useEffect(() => {
    if (!canSwitchMode) return;
    const onKey = (e: KeyboardEvent) => {
      const mode = viewModeHotkey(e);
      if (!mode || document.activeElement?.closest("[role=dialog]")) return;
      e.preventDefault();
      setViewMode(mode);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canSwitchMode, setViewMode]);

  if (!view && !move) return children;

  return (
    <MountainMapContext value={handleRef}>
      <ResortSceneContext value={sceneResort ? scene : null}>
        <div
          className={cn(
            "relative",
            onResortRoute ? "h-dvh min-h-[600px] overflow-hidden" : "min-h-dvh",
          )}
        >
          <div
            className={cn(
              "absolute inset-x-0 top-0 h-dvh min-h-[600px] overflow-hidden",
              atResort
                ? "[--map-inset-bottom:5.25rem] [--map-inset-right:0.5rem]"
                : "[--map-inset-bottom:0.5rem] [--map-inset-right:0.5rem]",
            )}
          >
            <MountainMap
              ref={handleRef}
              label={atResort ? `${view.resort.name} in 3D` : "Globe of every Ikon Pass resort"}
              pose={atResort ? view.resort.camera : globePose(readViewport())}
              initialReveal={revealFor(view)}
              sun={sun}
              outline={features?.area ?? null}
              features={features}
              hiddenLayers={query.hidden}
              selectedId={selected?.id ?? null}
              liveStatus={status.index}
              flash={flash}
              onFeatureHover={featureHover.set}
              onFeatureClick={(f) => select(f?.id ?? null)}
              cameras={cameraScene}
              onCameraHover={cameraHover.set}
              onCameraClick={onCameraClick}
              onShowCamera={cameraFocus.show}
              markers={markers}
              viewMode={viewMode}
              onViewModeChange={setViewMode}
              showControls={atResort && !moving}
              padding={view ? paddingFor(view, railWidth) : undefined}
              controlsClassName="bottom-36"
            />
            <FeatureTooltip store={featureHover} />
            <GlobeTooltip store={markerHover} />
            {sceneResort && atResort && !moving ? (
              <CameraHud
                handleRef={handleRef}
                resort={sceneResort}
                cameras={cameraList}
                focus={cameraFocus}
                hover={cameraHover}
              />
            ) : null}
          </div>
          <div
            aria-busy={moving}
            className={cn(
              "pointer-events-none transition-opacity duration-300",
              onResortRoute ? "absolute inset-0" : "relative",
              moving && "opacity-0 [&_*]:pointer-events-none!",
            )}
          >
            {children}
          </div>
        </div>
      </ResortSceneContext>
    </MountainMapContext>
  );
}
