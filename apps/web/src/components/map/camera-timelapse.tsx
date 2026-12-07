"use client";

import type { Camera } from "@firstchair/adapters";
import { HistoryIcon, LoaderIcon, MoonIcon, RadioIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { NEAREST_FRAME_MS, type ArchiveFrame } from "@/lib/cameras/archive";
import { isCivilDaylight } from "@/lib/cameras/daylight";
import { formatFrameDateTime } from "@/lib/cameras/frame";
import { createFramePreloader, type FramePreloader } from "@/lib/cameras/frame-preloader";
import {
  DAY_SCRUB_MS,
  DAY_SCRUB_STEP_MS,
  neighbours,
  resolveTimelapse,
  timelapseTarget,
  type TimelapseView,
} from "@/lib/cameras/timelapse";
import { useCameraArchive, type CameraArchive } from "@/lib/cameras/use-camera-archive";
import { useTimeline } from "@/lib/timeline/use-timeline";
import { timelineStore, type TimelineStore } from "@/lib/timeline/store";
import { cn } from "@/lib/utils";

const chip = "hud-numeric absolute rounded-sm bg-black/70 px-1.5 py-0.5 text-[10px]";

export type Timelapse = {
  archived: boolean;
  archive: CameraArchive;
  view: TimelapseView;
  /** The viewer's own scrub position, or null while it follows the timeline. */
  override: number | null;
  setOverride: (at: number | null) => void;
};

/**
 * What the open viewer shows for the timeline's moment: live at the present and in the forecast, and in the past the
 * archived frame nearest `t`. The viewer's own 24-hour scrub takes over until the timeline is scrubbed, stepped, or
 * played again.
 */
export function useTimelapse(camera: Camera, store: TimelineStore = timelineStore): Timelapse {
  const archived = camera.archive === true;
  const from = useTimeline((s) => Math.min(s.range.from, s.range.now - DAY_SCRUB_MS), store);
  const archive = useCameraArchive(camera, from);
  const [scrub, setScrub] = useState<{ cameraId: string; at: number } | null>(null);
  const override = scrub?.cameraId === camera.id ? scrub.at : null;

  useEffect(() => {
    const release = () => setScrub(null);
    const offTime = store.on("time", ({ cause }) => {
      if (cause === "scrub" || cause === "step" || cause === "url" || cause === "api") release();
    });
    const offPlay = store.on("play", release);
    return () => {
      offTime();
      offPlay();
    };
  }, [store]);

  const target = useTimeline((s) => timelapseTarget(s.t.getTime(), s.range.now, override), store);
  const view = useMemo(() => resolveTimelapse(archive.times, target), [archive.times, target]);
  const setOverride = useCallback(
    (at: number | null) => setScrub(at === null ? null : { cameraId: camera.id, at }),
    [camera.id],
  );
  return { archived, archive, view, override, setOverride };
}

/**
 * The archived frame for the moment on screen, laid over the live picture. A frame is fetched and decoded before it
 * replaces the one showing, and the next dozen are decoded ahead, so playback steps through frames without flashing.
 * When several are in flight, whichever lands closest to the moment wins.
 */
export function ArchiveStage({
  camera,
  frames,
  view,
  timeZone,
}: {
  camera: Camera;
  frames: readonly ArchiveFrame[];
  view: Extract<TimelapseView, { kind: "frame" }>;
  timeZone: string;
}) {
  const preloader = useRef<FramePreloader | null>(null);
  preloader.current ??= createFramePreloader();
  const [shown, setShown] = useState<ArchiveFrame | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const targetRef = useRef(view.target);
  useEffect(() => {
    targetRef.current = view.target;
  });

  const wanted = frames[view.index]!;
  useEffect(() => {
    const loader = preloader.current!;
    let current = true;
    const wantedAt = Date.parse(wanted.at);
    loader.load(wanted.url).then(
      () => {
        setFailed(null);
        setShown((prev) => {
          if (!prev || prev === wanted) return wanted;
          const t = targetRef.current;
          return Math.abs(Date.parse(prev.at) - t) < Math.abs(wantedAt - t) ? prev : wanted;
        });
      },
      () => {
        if (current) setFailed(wanted.url);
      },
    );
    for (const i of neighbours(view.index, frames.length)) {
      loader.load(frames[i]!.url).catch(() => {});
    }
    return () => {
      current = false;
    };
  }, [wanted, view.index, frames]);

  const fresh =
    shown && Math.abs(Date.parse(shown.at) - view.target) <= NEAREST_FRAME_MS ? shown : null;
  const at = fresh ? Date.parse(fresh.at) : null;
  return (
    <div
      data-testid="camera-archive"
      data-at={fresh?.at ?? ""}
      data-state={fresh ? "ready" : failed === wanted.url ? "failed" : "loading"}
      className="absolute inset-0 overflow-hidden bg-black"
    >
      {fresh && at !== null ? (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- archived stills, already decoded by the preloader */}
          <img
            src={fresh.url}
            alt={`${camera.name}, archived frame from ${formatFrameDateTime(at, timeZone)}`}
            className="size-full object-contain"
          />
          <p
            data-testid="archive-time"
            className={cn(chip, "bottom-1.5 left-1.5 inline-flex items-center gap-1")}
          >
            <HistoryIcon className="size-3" aria-hidden />
            Archived · {formatFrameDateTime(at, timeZone)}
          </p>
        </>
      ) : (
        <div className="flex size-full items-center justify-center gap-2 text-xs text-muted-foreground">
          {failed === wanted.url ? (
            "Couldn't load the archived frame."
          ) : (
            <>
              <LoaderIcon className="size-4 animate-spin" aria-hidden />
              Loading the archived frame…
            </>
          )}
        </div>
      )}
      <a
        data-testid="archive-attribution"
        href={camera.attributionUrl}
        target="_blank"
        rel="noopener"
        className={cn(chip, "right-1.5 bottom-1.5 text-foreground/90 hover:underline")}
      >
        {camera.attribution}
      </a>
    </div>
  );
}

/** Why the viewer is live while the timeline is in the past. */
export function TimelapseNote({
  camera,
  view,
  archived,
  timeZone,
}: {
  camera: Camera;
  view: TimelapseView;
  archived: boolean;
  timeZone: string;
}) {
  if (view.kind !== "miss") return null;
  const [lng, lat] = camera.position;
  const when = formatFrameDateTime(view.target, timeZone);
  const dark = !isCivilDaylight(new Date(view.target), lat, lng);
  const text = !archived
    ? `This camera isn't archived · live view, not ${when}`
    : dark
      ? `Dark at ${when}; frames are kept in daylight only · live view`
      : `No archived frame near ${when} · live view`;
  return (
    <p
      role="status"
      data-testid="archive-miss"
      data-reason={!archived ? "not-archived" : dark ? "dark" : "gap"}
      className={cn(
        chip,
        "top-1.5 left-1.5 z-10 inline-flex max-w-[calc(100%-0.75rem)] items-center gap-1",
      )}
    >
      {dark && archived ? (
        <MoonIcon className="size-3 shrink-0" aria-hidden />
      ) : (
        <RadioIcon className="size-3 shrink-0" aria-hidden />
      )}
      <span className="truncate">{text}</span>
    </p>
  );
}

/** The viewer's own scrub over the camera's last 24 hours, apart from the snow timeline. */
export function DayScrub({ timelapse, timeZone }: { timelapse: Timelapse; timeZone: string }) {
  const { archive, view, override, setOverride } = timelapse;
  const [mountedAt] = useState(() => Date.now());
  const end = Math.floor((archive.loadedAt ?? mountedAt) / DAY_SCRUB_STEP_MS) * DAY_SCRUB_STEP_MS;
  const start = end - DAY_SCRUB_MS;
  const following = view.kind === "live" ? end : view.target;
  const value = Math.min(end, Math.max(start, override ?? following));
  const live = override === null && view.kind === "live";
  const inDay = archive.times.some((t) => t >= start);
  return (
    <div
      data-testid="day-scrub"
      className="mt-2 flex items-center gap-2 px-1 text-[11px] text-muted-foreground"
    >
      <HistoryIcon className="size-3.5 shrink-0" aria-hidden />
      <label htmlFor="day-scrub-input" className="shrink-0">
        Last 24h
      </label>
      <input
        id="day-scrub-input"
        type="range"
        min={start}
        max={end}
        step={DAY_SCRUB_STEP_MS}
        value={value}
        disabled={!inDay}
        aria-valuetext={live ? "Live" : formatFrameDateTime(value, timeZone)}
        onChange={(e) => setOverride(Number(e.currentTarget.value))}
        className="h-1 min-w-0 flex-1 cursor-pointer accent-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
      />
      <span
        data-testid="day-scrub-label"
        className="hud-numeric w-[5.5rem] shrink-0 text-right text-foreground"
      >
        {!inDay ? "No frames yet" : live ? "Live" : formatFrameDateTime(value, timeZone)}
      </span>
      {override !== null ? (
        <button
          type="button"
          onClick={() => setOverride(null)}
          className="shrink-0 rounded-md border border-white/15 bg-white/5 px-1.5 py-0.5 font-medium text-foreground outline-none hover:bg-white/10 focus-visible:ring-[3px] focus-visible:ring-ring/50"
        >
          Follow timeline
        </button>
      ) : null}
    </div>
  );
}
