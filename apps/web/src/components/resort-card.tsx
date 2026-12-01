"use client";

import type { Resort } from "@firstchair/resorts";

import { TravelLink } from "@/components/map/travel-link";
import { TierBadge } from "@/components/tier-badge";
import { regionLabel } from "@/lib/resorts";

export function ResortCard({ resort }: { resort: Resort }) {
  return (
    <TravelLink
      to={{ resort: resort.slug }}
      className="group hud-glass flex h-full flex-col gap-3 rounded-lg p-4 transition-colors outline-none hover:border-primary/40 hover:bg-accent/40 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-medium leading-snug group-hover:text-primary">{resort.name}</h3>
        <TierBadge tier={resort.tier} />
      </div>
      <p className="text-sm text-muted-foreground">{regionLabel(resort)}</p>
    </TravelLink>
  );
}
