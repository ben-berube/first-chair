import { getResort, listResorts } from "@firstchair/resorts";
import { GlobeIcon } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CommandPaletteTrigger } from "@/components/command-palette";
import { LiveStatusHud } from "@/components/map/live-status-hud";
import { ResortRail } from "@/components/map/resort-rail";
import { SnowTimeline } from "@/components/map/snow-timeline";
import { TravelLink } from "@/components/map/travel-link";
import { ViewModeSwitcher } from "@/components/map/view-mode-switcher";
import { WindRose } from "@/components/map/wind-rose";
import { ShellPlaceholder } from "@/components/shell-placeholder";
import { TierBadge } from "@/components/tier-badge";
import { regionLabel } from "@/lib/resorts";

export function generateStaticParams() {
  return listResorts().map((r) => ({ slug: r.slug }));
}

export async function generateMetadata({ params }: PageProps<"/r/[slug]">): Promise<Metadata> {
  const resort = getResort((await params).slug);
  return resort ? { title: resort.name } : {};
}

/** The HUD. The 3D map lives in the shared layout so it survives the fly-in and switching resorts. */
export default async function ResortPage({ params }: PageProps<"/r/[slug]">) {
  const resort = getResort((await params).slug);
  if (!resort) notFound();

  return (
    <main aria-label={`${resort.name} map`} className="pointer-events-none absolute inset-0">
      <header className="absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-3 p-3">
        <div className="hud-glass pointer-events-auto flex items-center gap-3 rounded-lg py-2 pr-4 pl-2">
          <TravelLink
            to="globe"
            title="Back to globe"
            className="rounded-md p-2 text-muted-foreground outline-none hover:bg-accent hover:text-primary focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <GlobeIcon className="size-4" aria-hidden />
            <span className="sr-only">Back to globe</span>
          </TravelLink>
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <h1 className="text-base font-semibold">{resort.name}</h1>
              <TierBadge tier={resort.tier} />
            </div>
            <p className="text-xs text-muted-foreground">
              {regionLabel(resort)}
              <span className="hud-numeric">
                {" · "}
                {resort.elevation.base}–{resort.elevation.summit} m
              </span>
            </p>
          </div>
        </div>
        {/* Below 2xl the header has no room for the HUD, so it drops under the controls, clear of the rail. */}
        <div className="order-last flex min-w-0 basis-full justify-end 2xl:order-none 2xl:flex-1 2xl:basis-0 2xl:justify-start">
          <LiveStatusHud
            slug={resort.slug}
            resortName={resort.name}
            timezone={resort.timezone}
            className="min-w-0"
          />
        </div>
        <div className="pointer-events-auto flex items-center gap-2">
          <ViewModeSwitcher />
          <CommandPaletteTrigger className="hud-glass" />
          <section aria-label="Jarvis" className="hud-glass h-9 w-28 rounded-md p-1">
            <ShellPlaceholder label="Jarvis" className="p-0" />
          </section>
        </div>
      </header>

      <aside
        aria-label="Panels"
        className="hud-glass pointer-events-auto absolute top-20 bottom-24 left-3 w-64 rounded-lg p-2 lg:w-80"
      >
        <ResortRail />
      </aside>

      <WindRose className="pointer-events-auto absolute top-36 right-3 2xl:top-20" />

      <section
        aria-label="Timeline"
        className="hud-glass pointer-events-auto absolute inset-x-3 bottom-3 h-16 rounded-lg px-3 py-1.5"
      >
        <SnowTimeline slug={resort.slug} timezone={resort.timezone} />
      </section>
    </main>
  );
}
