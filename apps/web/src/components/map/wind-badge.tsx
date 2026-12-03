import { WindIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import type { WindHoldRisk } from "@/lib/wind/exposure";

/** Amber chip for a lift whose top station gusts over its wind-hold threshold, matching the badge on the map. */
export function WindBadge({ risk, className }: { risk: WindHoldRisk; className?: string }) {
  const gust = Math.round(risk.gustKmh);
  return (
    <span
      title={`Wind hold risk: gusts ${gust} km/h at ${risk.band}, over the ${risk.thresholdKmh} km/h limit for this lift`}
      className={cn(
        "hud-numeric inline-flex items-center gap-0.5 rounded bg-amber-400/15 px-1 text-[10px] whitespace-nowrap text-amber-300",
        className,
      )}
    >
      <WindIcon className="size-3" aria-hidden />
      {gust}
      <span className="sr-only"> km/h gusts, wind hold risk</span>
    </span>
  );
}
