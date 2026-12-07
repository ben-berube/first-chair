"use client";

import { CrosshairIcon, NavigationIcon, SlidersHorizontalIcon } from "lucide-react";
import { useEffect, useId, useState, type RefObject } from "react";

import type { CameraPose } from "@/lib/map/pose";
import { EXAGGERATION_RANGE } from "@/lib/map/style";
import { cn } from "@/lib/utils";

export type DevInfo = {
  pose: CameraPose;
  exaggeration: number;
  setExaggeration: (value: number) => void;
  /** Incremented by the map on every render; the panel turns it into frames per second. */
  framesRef: RefObject<number>;
  providers: string;
  warnings: string[];
};

const iconButton =
  "hud-glass flex size-9 items-center justify-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50";

/** The needle and heading are written straight to the DOM on every rotate frame, so orbiting never re-renders React. */
export function MapControls({
  className,
  needleRef,
  headingRef,
  onResetNorth,
  onResetView,
  dev,
}: {
  className?: string;
  needleRef: RefObject<HTMLSpanElement | null>;
  headingRef: RefObject<HTMLSpanElement | null>;
  onResetNorth: () => void;
  onResetView: () => void;
  dev?: DevInfo;
}) {
  const [devOpen, setDevOpen] = useState(false);
  return (
    <div
      className={cn(
        "pointer-events-none absolute right-3 bottom-3 flex flex-col items-end gap-2",
        className,
      )}
    >
      {dev && devOpen ? <DevPanel dev={dev} /> : null}
      <div className="pointer-events-auto flex items-center gap-2">
        <span
          ref={headingRef}
          aria-hidden
          data-testid="map-heading"
          className="hud-glass hud-numeric rounded-md px-2 py-1 text-[11px] text-muted-foreground"
        />
        <button type="button" onClick={onResetNorth} className={iconButton} title="Reset north">
          <span ref={needleRef} className="flex will-change-transform">
            <NavigationIcon className="size-4 -rotate-45 fill-primary text-primary" aria-hidden />
          </span>
          <span className="sr-only">Reset map to north</span>
        </button>
      </div>
      <button
        type="button"
        onClick={onResetView}
        className={cn(iconButton, "pointer-events-auto")}
        title="Back to the resort view"
      >
        <CrosshairIcon className="size-4" aria-hidden />
        <span className="sr-only">Back to the resort view</span>
      </button>
      {dev ? (
        <button
          type="button"
          onClick={() => setDevOpen((v) => !v)}
          aria-pressed={devOpen}
          className={cn(iconButton, "pointer-events-auto", devOpen && "text-primary")}
          title="Map dev panel"
        >
          <SlidersHorizontalIcon className="size-4" aria-hidden />
          <span className="sr-only">Map dev panel</span>
        </button>
      ) : null}
    </div>
  );
}

function useFps(framesRef: RefObject<number>): number {
  const [fps, setFps] = useState(0);
  useEffect(() => {
    let last = framesRef.current;
    let lastAt = performance.now();
    const id = setInterval(() => {
      const now = performance.now();
      setFps(Math.round(((framesRef.current - last) * 1000) / (now - lastAt)));
      last = framesRef.current;
      lastAt = now;
    }, 500);
    return () => clearInterval(id);
  }, [framesRef]);
  return fps;
}

function DevPanel({ dev }: { dev: DevInfo }) {
  const sliderId = useId();
  const fps = useFps(dev.framesRef);
  const { pose } = dev;
  const rows: [string, string][] = [
    ["FPS", fps === 0 ? "idle" : String(fps)],
    ["LNG", pose.center[0].toFixed(5)],
    ["LAT", pose.center[1].toFixed(5)],
    ["ZOOM", pose.zoom.toFixed(2)],
    ["PITCH", `${pose.pitch.toFixed(1)}°`],
    ["BEARING", `${pose.bearing.toFixed(1)}°`],
  ];
  return (
    <section
      aria-label="Map dev panel"
      className="hud-glass pointer-events-auto w-56 rounded-lg p-3 text-xs"
    >
      <p className="mb-2 font-mono tracking-widest text-muted-foreground uppercase">Dev</p>
      <label htmlFor={sliderId} className="flex items-center justify-between">
        <span>Terrain exaggeration</span>
        <span className="hud-numeric">{dev.exaggeration.toFixed(1)}×</span>
      </label>
      <input
        id={sliderId}
        type="range"
        min={EXAGGERATION_RANGE.min}
        max={EXAGGERATION_RANGE.max}
        step={EXAGGERATION_RANGE.step}
        value={dev.exaggeration}
        onChange={(e) => dev.setExaggeration(Number(e.target.value))}
        className="mt-1 w-full accent-primary"
      />
      <dl className="hud-numeric mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted-foreground">{k}</dt>
            <dd className="text-right">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-2 text-[11px] text-muted-foreground">{dev.providers}</p>
      {dev.warnings.map((w) => (
        <p key={w} className="mt-1 text-[11px] text-warning">
          {w}
        </p>
      ))}
    </section>
  );
}
