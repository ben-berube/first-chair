"use client";

import { youtubeVideoId } from "@firstchair/adapters/camera-kind";
import type { Camera } from "@firstchair/adapters";
import {
  ArrowLeftIcon,
  ExternalLinkIcon,
  LoaderIcon,
  ScanEyeIcon,
  VideoOffIcon,
  XIcon,
} from "lucide-react";
import dynamic from "next/dynamic";
import { memo, useCallback, useEffect, useRef, useState, type Ref } from "react";

import {
  CAMERA_KIND_LABEL,
  CAMERA_KIND_TITLE,
  facing,
  formatFrameTime,
  frameUrl,
  isMixedContent,
  refreshDelayMs,
} from "@/lib/cameras/frame";
import { loadYouTubeApi, type YouTubePlayer } from "@/lib/cameras/youtube-api";
import type { UnitSystem } from "@/lib/conditions/schema";
import { formatElevation } from "@/lib/conditions/units";
import { cn } from "@/lib/utils";

import { ArchiveStage, DayScrub, TimelapseNote, useTimelapse } from "./camera-timelapse";

/** hls.js is only fetched when someone opens an HLS camera. */
const HlsPlayer = dynamic(() => import("./hls-player"), { ssr: false });

/** How long a camera gets to show its first frame before the viewer gives up and links to the resort. */
export const CAMERA_LOAD_TIMEOUT_MS = 15_000;

export type CameraFailure = "error" | "timeout" | "mixed-content" | "unsupported" | "unreachable";

type PlayState =
  { kind: "loading" } | { kind: "ready" } | { kind: "failed"; reason: CameraFailure };

type PlayerProps = {
  camera: Camera;
  timeZone: string;
  onReady: () => void;
  onFail: (reason: CameraFailure) => void;
  /** The picture's width over height, once known. */
  onAspect?: ((aspect: number) => void) | undefined;
};

function failureText(reason: CameraFailure): string {
  switch (reason) {
    case "error":
      return "The camera didn't load. It may be offline, or its server may not allow embedding.";
    case "timeout":
      return "The camera took too long to answer.";
    case "mixed-content":
      return "The camera is served over plain http, which this page can't show.";
    case "unsupported":
      return "This browser can't play the stream.";
    case "unreachable":
      return "The camera's server couldn't be reached.";
    default: {
      const unreachable: never = reason;
      return unreachable;
    }
  }
}

/** A still, reloaded every `refreshSeconds`. A failed reload keeps the last frame and says so. */
function JpegFrame({ camera, timeZone, onReady, onFail, onAspect }: PlayerProps) {
  const [frame, setFrame] = useState<{ src: string; at: number } | null>(null);
  const [stale, setStale] = useState(false);
  const aspectRef = useRef(onAspect);
  useEffect(() => {
    aspectRef.current = onAspect;
  });

  useEffect(() => {
    let cancelled = false;
    let loaded = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let image: HTMLImageElement | null = null;
    const schedule = () => {
      timer = setTimeout(load, refreshDelayMs(camera.refreshSeconds));
    };
    function load() {
      const src = frameUrl(camera.url, Date.now(), camera.refreshSeconds);
      const next = new Image();
      image = next;
      next.onload = () => {
        if (cancelled) return;
        loaded = true;
        if (next.naturalHeight > 0) aspectRef.current?.(next.naturalWidth / next.naturalHeight);
        setFrame({ src, at: Date.now() });
        setStale(false);
        onReady();
        schedule();
      };
      next.onerror = () => {
        if (cancelled) return;
        if (!loaded) {
          onFail("error");
          return;
        }
        setStale(true);
        schedule();
      };
      next.src = src;
    }
    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (image) image.src = "";
    };
  }, [camera.url, camera.refreshSeconds, onReady, onFail]);

  if (!frame) return null;
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element -- resort hosts are arbitrary and the frame changes every few minutes */}
      <img
        src={frame.src}
        alt={`${camera.name}, latest frame`}
        className="size-full object-contain"
      />
      <p
        data-testid="last-frame"
        data-stale={stale}
        className={cn(
          "hud-numeric absolute bottom-1.5 left-1.5 rounded-sm bg-black/70 px-1.5 py-0.5 text-[10px]",
          stale ? "text-status-hold" : "text-foreground",
        )}
      >
        {stale ? "Couldn't refresh · " : ""}Last frame {formatFrameTime(frame.at, timeZone)}
      </p>
    </>
  );
}

/** A motion JPEG stream, which an `img` plays by itself. */
function MjpegStream({ camera, onReady, onFail, onAspect }: PlayerProps) {
  const ref = useRef<HTMLImageElement>(null);
  useEffect(() => {
    // Not every browser fires `load` for a multipart stream; a decoded first frame means it is playing.
    const poll = setInterval(() => {
      const img = ref.current;
      if (img?.naturalWidth) {
        clearInterval(poll);
        onAspect?.(img.naturalWidth / img.naturalHeight);
        onReady();
      }
    }, 500);
    return () => clearInterval(poll);
  }, [onReady, onAspect]);
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a live multipart stream, not an optimizable image
    <img
      ref={ref}
      src={camera.url}
      alt={`${camera.name}, live`}
      className="size-full object-contain"
      onLoad={onReady}
      onError={() => onFail("error")}
    />
  );
}

/** A YouTube live embed through the IFrame Player API, which reports embedding refusals and removed videos. */
function YouTubeEmbed({ camera, onReady, onFail }: PlayerProps) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const videoId = youtubeVideoId(camera.url);
    if (!videoId) {
      onFail("error");
      return;
    }
    let cancelled = false;
    let player: YouTubePlayer | null = null;
    loadYouTubeApi().then(
      (YT) => {
        if (cancelled || !host.current) return;
        const target = document.createElement("div");
        host.current.replaceChildren(target);
        player = new YT.Player(target, {
          videoId,
          width: "100%",
          height: "100%",
          playerVars: { autoplay: 1, mute: 1, playsinline: 1, rel: 0 },
          events: {
            onReady: () => {
              if (!cancelled) onReady();
            },
            onError: () => {
              if (!cancelled) onFail("error");
            },
          },
        });
      },
      () => {
        if (!cancelled) onFail("unreachable");
      },
    );
    return () => {
      cancelled = true;
      player?.destroy();
    };
  }, [camera.url, onReady, onFail]);
  return <div ref={host} data-testid="camera-youtube" className="size-full [&_iframe]:size-full" />;
}

/**
 * A vendor's player page, framed. A frame can't report its own errors across origins, so an opaque request to the
 * same URL checks the host answers at all.
 */
function FramedPlayer({ camera, onReady, onFail }: PlayerProps) {
  useEffect(() => {
    const controller = new AbortController();
    fetch(camera.url, { mode: "no-cors", credentials: "omit", signal: controller.signal }).catch(
      () => {
        if (!controller.signal.aborted) onFail("unreachable");
      },
    );
    return () => controller.abort();
  }, [camera.url, onFail]);
  return (
    <iframe
      src={camera.url}
      title={`${camera.name} camera`}
      className="size-full border-0"
      allow="autoplay; fullscreen; picture-in-picture"
      allowFullScreen
      referrerPolicy="strict-origin-when-cross-origin"
      sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
      onLoad={onReady}
    />
  );
}

function Player(props: PlayerProps) {
  const { camera, onReady, onFail } = props;
  switch (camera.kind) {
    case "jpeg":
      return <JpegFrame {...props} />;
    case "mjpeg":
      return <MjpegStream {...props} />;
    case "hls":
      return (
        <HlsPlayer
          src={camera.url}
          title={`${camera.name} camera`}
          onReady={onReady}
          onFail={onFail}
        />
      );
    case "youtube":
      return <YouTubeEmbed {...props} />;
    case "iframe":
      return <FramedPlayer {...props} />;
    default: {
      const unreachable: never = camera.kind;
      return unreachable;
    }
  }
}

function Unavailable({ camera, reason }: { camera: Camera; reason: CameraFailure }) {
  return (
    <div
      role="status"
      data-testid="camera-fallback"
      data-reason={reason}
      className="flex size-full flex-col items-center justify-center gap-2 p-4 text-center"
    >
      <VideoOffIcon className="size-6 text-muted-foreground" aria-hidden />
      <p className="text-sm font-medium">Can&apos;t show this camera here</p>
      <p className="max-w-sm text-xs text-muted-foreground">{failureText(reason)}</p>
      <a
        href={camera.attributionUrl}
        target="_blank"
        rel="noopener"
        className="mt-1 inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-medium outline-none hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        Open on resort site
        <ExternalLinkIcon className="size-3" aria-hidden />
      </a>
    </div>
  );
}

/**
 * The picture: the kind's player, a spinner until it shows something, and the resort link if it never does. `fill`
 * sizes it to its box instead of 16:9, without restarting the player.
 */
const CameraStage = memo(function CameraStage({
  camera,
  timeZone,
  fill = false,
  onAspect,
}: {
  camera: Camera;
  timeZone: string;
  fill?: boolean;
  onAspect?: ((aspect: number) => void) | undefined;
}) {
  const [state, setState] = useState<PlayState>(() =>
    isMixedContent(camera.url, window.location.protocol)
      ? { kind: "failed", reason: "mixed-content" }
      : { kind: "loading" },
  );
  const onReady = useCallback(
    () => setState((s) => (s.kind === "loading" ? { kind: "ready" } : s)),
    [],
  );
  const onFail = useCallback(
    (reason: CameraFailure) =>
      setState((s) => (s.kind === "failed" ? s : { kind: "failed", reason })),
    [],
  );

  useEffect(() => {
    if (state.kind !== "loading") return;
    const timer = setTimeout(() => onFail("timeout"), CAMERA_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [state.kind, onFail]);

  return (
    <div
      data-testid="camera-stage"
      data-state={state.kind}
      className={cn(
        "relative overflow-hidden rounded-md",
        fill ? "size-full" : "aspect-video bg-black/60",
      )}
    >
      {state.kind === "failed" ? (
        <Unavailable camera={camera} reason={state.reason} />
      ) : (
        <>
          <Player
            camera={camera}
            timeZone={timeZone}
            onReady={onReady}
            onFail={onFail}
            onAspect={onAspect}
          />
          {state.kind === "loading" ? (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <LoaderIcon className="size-4 animate-spin" aria-hidden />
              Connecting to the camera…
            </div>
          ) : null}
        </>
      )}
    </div>
  );
});

export function KindBadge({ kind }: { kind: Camera["kind"] }) {
  return (
    <span
      data-testid="kind-badge"
      title={CAMERA_KIND_TITLE[kind]}
      className="rounded-sm border border-white/10 px-1 font-mono text-[9px] leading-tight tracking-wider text-muted-foreground uppercase"
    >
      {CAMERA_KIND_LABEL[kind]}
    </span>
  );
}

/**
 * Where the viewer sits over the map: docked beside the left rail, anchored beside its billboard, or, while the map
 * looks through the camera, its picture laid over the map and faded to half once the map has `arrived`, so the two can
 * be compared. The owner moves an anchored panel, and sizes the overlaid picture (`camera-frame`), through `panelRef`.
 */
export type ViewerPlacement =
  { kind: "docked" } | { kind: "anchored" } | { kind: "overlay"; arrived: boolean };

const DOCKED: ViewerPlacement = { kind: "docked" };
const iconButton =
  "rounded-md p-1 text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50";
const textButton =
  "inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-white/5 px-2 py-1 text-xs font-medium outline-none hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-ring/50";

/** The open camera over the map. Esc or the close button puts it away. */
export function CameraViewer({
  camera,
  timeZone,
  system,
  onClose,
  placement = DOCKED,
  panelRef,
  onLookThrough,
  onExitLookThrough,
  onAspect,
}: {
  camera: Camera;
  timeZone: string;
  system: UnitSystem;
  onClose: () => void;
  placement?: ViewerPlacement;
  panelRef?: Ref<HTMLElement>;
  /** Offered when given: swings the map into the camera's own view. */
  onLookThrough?: (() => void) | undefined;
  onExitLookThrough?: (() => void) | undefined;
  onAspect?: ((aspect: number) => void) | undefined;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [onClose]);

  const [, , elevation] = camera.position;
  const overlay = placement.kind === "overlay" ? placement : null;
  const timelapse = useTimelapse(camera);
  const { view } = timelapse;
  return (
    <section
      ref={panelRef}
      role="dialog"
      aria-label={`${camera.name} camera`}
      data-placement={placement.kind}
      className={cn(
        overlay
          ? "pointer-events-none absolute inset-0"
          : "hud-glass pointer-events-auto absolute rounded-lg p-2",
        placement.kind === "docked" &&
          "top-20 left-[calc(0.75rem+16rem+0.75rem)] w-[min(40rem,calc(100%-18.25rem))] lg:left-[calc(0.75rem+20rem+0.75rem)] lg:w-[min(40rem,calc(100%-22.25rem))]",
        placement.kind === "anchored" && "top-0 left-0 w-[min(26rem,calc(100%-22.25rem))]",
      )}
    >
      <header
        className={cn(
          "flex items-center gap-2 px-1",
          overlay
            ? "hud-glass pointer-events-auto absolute top-20 left-1/2 z-10 max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-lg py-1.5 pr-1.5 pl-3"
            : "mb-2",
        )}
      >
        <h2 className="min-w-0 truncate text-sm font-semibold">{camera.name}</h2>
        <KindBadge kind={camera.kind} />
        {overlay ? (
          <>
            <span className="shrink-0 text-xs text-muted-foreground">
              {overlay.arrived ? "Looking through" : "Swinging in…"}
            </span>
            <button type="button" onClick={onExitLookThrough} className={textButton}>
              <ArrowLeftIcon className="size-3" aria-hidden />
              Back to map
            </button>
          </>
        ) : onLookThrough ? (
          <button
            type="button"
            onClick={onLookThrough}
            className={cn(textButton, "ml-auto")}
            title="Swing the map into this camera's view"
          >
            <ScanEyeIcon className="size-3" aria-hidden />
            Look through this cam
          </button>
        ) : null}
        <button
          type="button"
          onClick={onClose}
          className={cn(iconButton, !overlay && !onLookThrough && "ml-auto")}
          title="Close (Esc)"
        >
          <XIcon className="size-4" aria-hidden />
          <span className="sr-only">Close camera</span>
        </button>
      </header>
      <div
        data-testid="camera-frame"
        data-view={view.kind}
        className={cn(
          "relative",
          overlay &&
            "absolute overflow-hidden rounded-sm ring-1 ring-white/40 transition-opacity duration-700",
          overlay && (overlay.arrived ? "opacity-50" : "opacity-0"),
        )}
      >
        <CameraStage
          key={camera.id}
          camera={camera}
          timeZone={timeZone}
          fill={overlay !== null}
          onAspect={onAspect}
        />
        {view.kind === "frame" ? (
          <ArchiveStage
            key={camera.id}
            camera={camera}
            frames={timelapse.archive.frames}
            view={view}
            timeZone={timeZone}
          />
        ) : null}
        <TimelapseNote
          camera={camera}
          view={view}
          archived={timelapse.archived}
          timeZone={timeZone}
        />
      </div>
      {timelapse.archived && !overlay ? (
        <DayScrub timelapse={timelapse} timeZone={timeZone} />
      ) : null}
      <footer
        className={cn(
          "mt-2 flex items-center justify-between gap-2 px-1 text-[11px] text-muted-foreground",
          overlay && "hidden",
        )}
      >
        <span className="hud-numeric">
          {formatElevation(elevation, system)}
          {camera.bearing !== undefined ? ` · ${facing(camera.bearing)}` : ""}
        </span>
        <a
          href={camera.attributionUrl}
          target="_blank"
          rel="noopener"
          className="inline-flex items-center gap-1 underline-offset-2 hover:text-foreground hover:underline"
        >
          {camera.attribution}
          <ExternalLinkIcon className="size-3" aria-hidden />
        </a>
      </footer>
    </section>
  );
}
