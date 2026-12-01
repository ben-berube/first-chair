"use client";

import { useSyncExternalStore } from "react";

import type { FeatureHover } from "@/lib/map/feature-overlay";
import { featureKindLabel, hoverStats } from "@/lib/map/feature-format";
import { featureLabel } from "@/lib/map/resort-features";

import { FeatureSwatch } from "./feature-swatch";

export type HoverStore<T = FeatureHover> = {
  get(): T | null;
  set(hover: T | null): void;
  subscribe(onChange: () => void): () => void;
};

/** Pointer moves land here instead of in React state, so only the tooltip re-renders while hovering. */
export function createHoverStore<T = FeatureHover>(): HoverStore<T> {
  let current: T | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => current,
    set(hover) {
      if (hover === null && current === null) return;
      current = hover;
      for (const l of listeners) l();
    },
    subscribe(onChange) {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
  };
}

const OFFSET_PX = 14;
const noHover = () => null;

export function FeatureTooltip({ store }: { store: HoverStore }) {
  const hover = useSyncExternalStore(store.subscribe, store.get, noHover);
  if (!hover) return null;
  const { feature, x, y } = hover;
  const stats = hoverStats(feature);
  return (
    <div
      role="tooltip"
      className="hud-glass pointer-events-none absolute top-0 left-0 z-10 max-w-64 rounded-md px-3 py-2 text-xs shadow-lg"
      style={{ transform: `translate(${x + OFFSET_PX}px, ${y + OFFSET_PX}px)` }}
    >
      <p className="font-semibold text-foreground">{featureLabel(feature)}</p>
      <p className="mt-0.5 flex items-center gap-1.5 text-muted-foreground">
        <FeatureSwatch feature={feature} />
        {featureKindLabel(feature)}
      </p>
      {stats.length > 0 ? (
        <dl className="hud-numeric mt-1.5 flex gap-3">
          {stats.map((s) => (
            <div key={s.label}>
              <dt className="text-[10px] tracking-wider text-muted-foreground uppercase">
                {s.label}
              </dt>
              <dd className="text-foreground">{s.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}
