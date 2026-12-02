import type { LiftStatusValue } from "@firstchair/adapters";

import {
  FEATURE_PALETTE,
  LIFT_COLOR,
  liftColor,
  RUN_COLOR,
  type Rgba,
} from "@/lib/map/feature-style";
import type { Difficulty, ResortFeature } from "@/lib/map/resort-features";
import { cn } from "@/lib/utils";

const css = ([r, g, b]: Rgba) => `rgb(${r} ${g} ${b})`;

/** Trail-sign shapes: green circle, blue square, black diamond, two for double black. */
export function DifficultySwatch({
  difficulty,
  className,
}: {
  difficulty: Difficulty;
  className?: string;
}) {
  const color = css(RUN_COLOR[difficulty]);
  const dark = difficulty === "black" || difficulty === "double-black";
  const shape = cn(
    "inline-block size-2.5 shrink-0",
    dark && "ring-1 ring-white/70",
    difficulty === "green" || difficulty === "unknown"
      ? "rounded-full"
      : difficulty === "park"
        ? "rounded-[3px]"
        : dark
          ? "size-2 rotate-45"
          : "rounded-[1px]",
  );
  return (
    <span aria-hidden className={cn("inline-flex items-center gap-1", className)}>
      <span className={shape} style={{ backgroundColor: color }} />
      {difficulty === "double-black" ? (
        <span className={shape} style={{ backgroundColor: color }} />
      ) : null}
    </span>
  );
}

export function LiftSwatch({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block h-0.5 w-3 shrink-0 rounded-full", className)}
      style={{ backgroundColor: css(LIFT_COLOR) }}
    />
  );
}

/** The dot a lift's status shows as in the HUD, in the satellite map's lift colors. */
export function LiftStatusSwatch({
  status,
  className,
}: {
  status: LiftStatusValue;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-block size-2 shrink-0 rounded-full",
        status === "hold" && "motion-safe:animate-pulse",
        status === "scheduled" && "border border-dashed border-current bg-transparent!",
        className,
      )}
      style={{
        backgroundColor: css(liftColor(FEATURE_PALETTE.tactical, status)),
        color: css(LIFT_COLOR),
      }}
    />
  );
}

export function FeatureSwatch({ feature }: { feature: ResortFeature }) {
  return feature.kind === "run" ? (
    <DifficultySwatch difficulty={feature.difficulty} />
  ) : (
    <LiftSwatch />
  );
}
