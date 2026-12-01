import { getResort, RESORTS, TIERS } from "@firstchair/resorts";
import { ChevronDownIcon, MountainIcon, PlaneLandingIcon } from "lucide-react";

import { CommandPaletteTrigger } from "@/components/command-palette";
import { TravelLink } from "@/components/map/travel-link";
import { ResortPicker } from "@/components/resort-picker";
import { buttonVariants } from "@/components/ui/button";
import { HEADLINE_SLUG, MARKER_RADIUS } from "@/lib/map/globe-points";
import { tierLabel } from "@/lib/resorts";
import { SITE_NAME, SITE_TAGLINE } from "@/lib/site";
import { cn } from "@/lib/utils";

const countryCount = new Set(RESORTS.map((r) => r.country)).size;
const headline = getResort(HEADLINE_SLUG);

/** The globe fills the first screen (the map lives in the layout); every resort card sits below the fold. */
export default function Home() {
  return (
    <>
      <section
        aria-label="Globe"
        className="relative flex h-dvh min-h-[600px] flex-col justify-between gap-6 p-3 sm:p-4"
      >
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="hud-glass pointer-events-auto flex flex-col gap-1 rounded-lg px-4 py-3">
            <div className="flex items-center gap-2">
              <MountainIcon className="size-5 text-primary" aria-hidden />
              <h1 className="text-xl font-semibold tracking-tight">{SITE_NAME}</h1>
            </div>
            <p className="text-sm text-muted-foreground">{SITE_TAGLINE}</p>
            <p className="hud-numeric text-xs text-muted-foreground">
              {RESORTS.length} mountains · {countryCount} countries · 2026/27 season
            </p>
          </div>
          <CommandPaletteTrigger className="hud-glass pointer-events-auto" />
        </header>

        <div className="flex flex-col items-center gap-3 pb-14">
          {headline ? (
            <TravelLink
              to={{ resort: headline.slug }}
              className={cn(
                buttonVariants({ size: "lg" }),
                "pointer-events-auto shadow-[0_0_24px_-4px_#26b5ce]",
              )}
            >
              <PlaneLandingIcon aria-hidden />
              Fly to {headline.name}
            </TravelLink>
          ) : null}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <ul
              aria-label="Point size by pass tier"
              className="hud-glass hud-numeric pointer-events-auto flex items-center gap-3 rounded-full px-3 py-1.5 text-[11px] text-muted-foreground"
            >
              {TIERS.map((tier) => (
                <li key={tier} className="flex items-center gap-1.5">
                  <span
                    aria-hidden
                    className="rounded-full bg-[#eafcff] ring-1 ring-primary"
                    style={{ width: MARKER_RADIUS[tier] * 2, height: MARKER_RADIUS[tier] * 2 }}
                  />
                  {tierLabel(tier)}
                </li>
              ))}
            </ul>
            <a
              href="#resorts"
              className="hud-glass pointer-events-auto flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              Browse all {RESORTS.length} resorts
              <ChevronDownIcon className="size-3.5" aria-hidden />
            </a>
          </div>
        </div>
      </section>

      <main
        id="resorts"
        className="pointer-events-auto relative scroll-mt-0 border-t border-border bg-background"
      >
        <div className="mx-auto flex max-w-7xl flex-col gap-6 px-6 py-10">
          <h2 className="text-2xl font-semibold tracking-tight">Every Ikon Pass mountain</h2>
          <ResortPicker />
        </div>
      </main>
    </>
  );
}
