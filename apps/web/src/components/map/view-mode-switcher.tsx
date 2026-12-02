"use client";

import { useRef, type KeyboardEvent } from "react";

import { useResortScene } from "@/components/map/map-stage";
import { VIEW_MODE_HOTKEY, VIEW_MODE_LABEL, VIEW_MODES } from "@/lib/map/view-mode";
import { cn } from "@/lib/utils";

const STEP: Partial<Record<string, number>> = {
  ArrowRight: 1,
  ArrowDown: 1,
  ArrowLeft: -1,
  ArrowUp: -1,
};

/** `[1] WIREFRAME | [2] ALPINE ART | [3] TACTICAL`. Also driven by the 1, 2, and 3 keys anywhere on the page. */
export function ViewModeSwitcher({ className }: { className?: string }) {
  const { viewMode, setViewMode } = useResortScene();
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (e: KeyboardEvent, index: number) => {
    const step = STEP[e.key];
    if (step === undefined) return;
    e.preventDefault();
    const next = (index + step + VIEW_MODES.length) % VIEW_MODES.length;
    setViewMode(VIEW_MODES[next]!);
    buttons.current[next]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label="Map view"
      className={cn("hud-glass flex h-9 items-center gap-0.5 rounded-md p-0.5", className)}
    >
      {VIEW_MODES.map((mode, i) => {
        const checked = mode === viewMode;
        const key = VIEW_MODE_HOTKEY[mode];
        return (
          <button
            key={mode}
            ref={(el) => {
              buttons.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            aria-keyshortcuts={key}
            tabIndex={checked ? 0 : -1}
            title={`${VIEW_MODE_LABEL[mode]} (${key})`}
            onClick={() => setViewMode(mode)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              "flex h-full items-center gap-1.5 rounded px-2.5 font-mono text-[11px] tracking-widest uppercase transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
              checked
                ? "bg-primary/15 text-primary ring-1 ring-primary/60 ring-inset"
                : "text-muted-foreground hover:bg-white/5 hover:text-foreground",
            )}
          >
            <span className="hud-numeric">[{key}]</span>
            <span className="hidden md:inline">{VIEW_MODE_LABEL[mode]}</span>
          </button>
        );
      })}
    </div>
  );
}
