import { RESORTS } from "@firstchair/resorts";
import { MountainIcon } from "lucide-react";

import { CommandPaletteTrigger } from "@/components/command-palette";
import { ResortPicker } from "@/components/resort-picker";
import { SITE_NAME, SITE_TAGLINE } from "@/lib/site";

const countryCount = new Set(RESORTS.map((r) => r.country)).size;

export default function Home() {
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-10 px-6 py-10">
      <header className="flex flex-wrap items-end justify-between gap-6">
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-3">
            <MountainIcon className="size-8 text-primary" aria-hidden />
            <h1 className="text-4xl font-semibold tracking-tight">{SITE_NAME}</h1>
          </div>
          <p className="text-muted-foreground">{SITE_TAGLINE}</p>
          <p className="hud-numeric text-xs text-muted-foreground">
            {RESORTS.length} mountains · {countryCount} countries · 2026/27 season
          </p>
        </div>
        <CommandPaletteTrigger />
      </header>
      <main>
        <ResortPicker />
      </main>
    </div>
  );
}
