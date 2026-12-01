import { getResort, listResorts, type Resort } from "@firstchair/resorts";
import { ArrowLeftIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { CommandPaletteTrigger } from "@/components/command-palette";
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

export default async function ResortPage({ params }: PageProps<"/r/[slug]">) {
  const resort = getResort((await params).slug);
  if (!resort) notFound();

  return (
    <div className="relative h-dvh min-h-[600px] overflow-hidden">
      <main
        aria-label={`${resort.name} map`}
        className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgb(38_181_206/6%),transparent_70%)]"
      >
        <ShellPlaceholder
          label="Map"
          note="3D terrain renders here."
          className="rounded-none border-0"
        >
          <CameraReadout resort={resort} />
        </ShellPlaceholder>
      </main>

      <header className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-3 p-3">
        <div className="hud-glass pointer-events-auto flex items-center gap-3 rounded-lg py-2 pr-4 pl-2">
          <Link
            href="/"
            className="rounded-md p-2 text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            <ArrowLeftIcon className="size-4" aria-hidden />
            <span className="sr-only">All resorts</span>
          </Link>
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <h1 className="text-base font-semibold">{resort.name}</h1>
              <TierBadge tier={resort.tier} />
            </div>
            <p className="text-xs text-muted-foreground">{regionLabel(resort)}</p>
          </div>
        </div>
        <div className="pointer-events-auto flex items-center gap-2">
          <CommandPaletteTrigger className="hud-glass" />
          <section aria-label="Jarvis" className="hud-glass h-9 w-28 rounded-md p-1">
            <ShellPlaceholder label="Jarvis" className="p-0" />
          </section>
        </div>
      </header>

      <aside
        aria-label="Panels"
        className="hud-glass absolute top-20 bottom-24 left-3 w-64 rounded-lg p-2 lg:w-80"
      >
        <ShellPlaceholder label="Panels" note="Lifts, trails, weather, and cams." />
      </aside>

      <section
        aria-label="Timeline"
        className="hud-glass absolute inset-x-3 bottom-3 h-16 rounded-lg p-2"
      >
        <ShellPlaceholder label="Timeline" note="Snow timeline scrubber." />
      </section>
    </div>
  );
}

function CameraReadout({ resort }: { resort: Resort }) {
  const [lng, lat] = resort.center;
  const rows: [string, string][] = [
    ["LAT", lat.toFixed(4)],
    ["LNG", lng.toFixed(4)],
    ["BASE", `${resort.elevation.base} m`],
    ["SUMMIT", `${resort.elevation.summit} m`],
  ];
  return (
    <dl className="hud-numeric mt-3 grid grid-cols-[auto_auto] gap-x-4 gap-y-1 text-left text-xs">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="text-right">{v}</dd>
        </div>
      ))}
    </dl>
  );
}
