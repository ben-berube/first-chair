"use client";

import { getResort } from "@firstchair/resorts";
import { useSyncExternalStore } from "react";

import type { HoverStore } from "@/components/map/feature-tooltip";
import { TierBadge } from "@/components/tier-badge";
import type { MarkerHover } from "@/lib/map/globe-markers";
import { regionLabel } from "@/lib/resorts";

const OFFSET_PX = 14;
const noHover = () => null;

/** The resort under the pointer on the globe. */
export function GlobeTooltip({ store }: { store: HoverStore<MarkerHover> }) {
  const hover = useSyncExternalStore(store.subscribe, store.get, noHover);
  const resort = hover ? getResort(hover.slug) : undefined;
  if (!hover || !resort) return null;
  return (
    <div
      role="tooltip"
      className="hud-glass pointer-events-none absolute top-0 left-0 z-10 max-w-64 rounded-md px-3 py-2 text-xs shadow-lg"
      style={{ transform: `translate(${hover.x + OFFSET_PX}px, ${hover.y + OFFSET_PX}px)` }}
    >
      <p className="flex items-center gap-2">
        <span className="font-semibold text-foreground">{resort.name}</span>
        <TierBadge tier={resort.tier} className="px-1 py-0 text-[10px]" />
      </p>
      <p className="mt-0.5 text-muted-foreground">{regionLabel(resort)}</p>
    </div>
  );
}
