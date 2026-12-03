"use client";

import { compassPoint } from "@firstchair/weather/wind";
import { useEffect, useRef } from "react";

import { useMountainMap, useResortScene } from "@/components/map/map-stage";
import { cn } from "@/lib/utils";
import { AMBER_GUST_KMH } from "@/lib/wind/thresholds";
import { useSummitWind } from "@/lib/wind/use-wind-overlay";

const TICKS = Array.from({ length: 16 }, (_, i) => i * 22.5);

/**
 * Summit wind at the timeline moment: an arrow blowing the way the wind goes on a rose that turns with the map, so it
 * lines up with the particles, plus direction, speed, and gusts. Amber once gusts pass 40 km/h.
 */
export function WindRose({ className }: { className?: string }) {
  const { wind } = useResortScene();
  const summit = useSummitWind(wind.model);
  const mapRef = useMountainMap();
  const dialRef = useRef<SVGGElement>(null);

  useEffect(() => {
    const handle = mapRef.current;
    if (!handle || !summit) return;
    return handle.onBearing((bearing) => {
      dialRef.current?.setAttribute("transform", `rotate(${-bearing})`);
    });
  }, [mapRef, summit]);

  if (!summit) return null;
  const gusty = summit.gustKmh > AMBER_GUST_KMH;
  const point = compassPoint(summit.fromDeg);
  const speed = Math.round(summit.speedKmh);
  const gust = Math.round(summit.gustKmh);
  return (
    <section
      aria-label="Summit wind"
      data-gusty={gusty || undefined}
      className={cn(
        "hud-glass flex items-center gap-2 rounded-lg py-1.5 pr-3 pl-1.5 transition-opacity",
        !wind.visible && "opacity-70",
        className,
      )}
    >
      <svg viewBox="-24 -24 48 48" className="size-12 shrink-0" aria-hidden>
        <g ref={dialRef}>
          <circle r="21" className="fill-none stroke-white/15" strokeWidth="1" />
          {TICKS.map((deg) => (
            <line
              key={deg}
              y1={-21}
              y2={deg % 90 === 0 ? -17 : -19}
              transform={`rotate(${deg})`}
              className={deg === 0 ? "stroke-primary" : "stroke-white/30"}
              strokeWidth={deg % 90 === 0 ? 1.5 : 1}
            />
          ))}
          <text
            y={-11}
            textAnchor="middle"
            dominantBaseline="middle"
            className="fill-primary font-mono text-[7px]"
          >
            N
          </text>
          <g transform={`rotate(${summit.fromDeg})`}>
            <line
              y1={-15}
              y2={12}
              className={gusty ? "stroke-amber-400" : "stroke-foreground"}
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path
              d="M0 17 L-4.5 9 L4.5 9 Z"
              className={gusty ? "fill-amber-400" : "fill-foreground"}
            />
          </g>
        </g>
      </svg>
      <div className="flex flex-col leading-tight">
        <span className="font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
          Summit wind
        </span>
        <span className="hud-numeric text-sm font-semibold">
          {point} {speed}
          <span className="ml-0.5 text-[10px] font-normal text-muted-foreground">km/h</span>
        </span>
        <span
          className={cn(
            "hud-numeric text-[11px]",
            gusty ? "text-amber-300" : "text-muted-foreground",
          )}
        >
          Gusts {gust}
        </span>
      </div>
    </section>
  );
}
