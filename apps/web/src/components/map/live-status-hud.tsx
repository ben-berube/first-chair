"use client";

import { useEffect, useState, type ReactNode } from "react";

import { useResortScene } from "@/components/map/map-stage";
import { formatAge, freshness, openTerrain, type Freshness, type Tally } from "@/lib/status/live";
import { cn } from "@/lib/utils";

const FRESHNESS_TICK_MS = 30_000;
const nf = new Intl.NumberFormat("en-US");

function useNow(intervalMs: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

const PILL_TONE = {
  fresh: "border-status-open/40 bg-status-open/15 text-status-open",
  stale: "border-status-hold/40 bg-status-hold/15 text-status-hold",
  grey: "border-white/10 bg-white/5 text-muted-foreground",
} as const;

export function FreshnessPill({ value }: { value: Freshness | "loading" | "error" }) {
  const [tone, text] =
    value === "loading"
      ? (["grey", "loading…"] as const)
      : value === "error"
        ? (["stale", "status unavailable"] as const)
        : value.kind === "fresh"
          ? (["fresh", `updated ${formatAge(value.ageMinutes)}`] as const)
          : value.kind === "stale"
            ? (["stale", "stale"] as const)
            : value.kind === "waiting"
              ? (["grey", "no report yet"] as const)
              : (["grey", "no live feed yet"] as const);
  const title =
    typeof value === "object" && value.kind === "stale"
      ? value.ageMinutes === null
        ? "No report yet during operating hours"
        : `Last report ${formatAge(value.ageMinutes)}`
      : undefined;
  return (
    <span
      data-testid="freshness-pill"
      data-tone={tone}
      title={title}
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium whitespace-nowrap",
        PILL_TONE[tone],
      )}
    >
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {text}
    </span>
  );
}

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col leading-tight">
      <dt className="font-mono text-[10px] tracking-widest text-muted-foreground uppercase">
        {label}
      </dt>
      <dd className="hud-numeric text-sm font-semibold whitespace-nowrap">{children}</dd>
    </div>
  );
}

const tally = (t: Tally | null) =>
  t ? (
    <>
      {t.open}
      <span className="text-muted-foreground">/{t.total}</span>
    </>
  ) : (
    "—"
  );

const cm = (v: number | null) => (v === null ? "—" : `${nf.format(Math.round(v))} cm`);

/**
 * The open-terrain strip across the top of a resort's map: open lifts and trails, acres, new snow, base depth, and how
 * fresh the feed is. Resorts with no adapter get a grey strip that says so instead of any numbers.
 */
export function LiveStatusHud({
  slug,
  resortName,
  timezone,
  className,
}: {
  slug: string;
  resortName: string;
  timezone: string;
  className?: string;
}) {
  const { status } = useResortScene();
  const now = useNow(FRESHNESS_TICK_MS);
  const data = status.slug === slug ? status.data : null;
  const shell = "hud-glass pointer-events-auto flex items-center gap-4 rounded-lg px-3 py-1.5";

  if (!data) {
    return (
      <section aria-label="Live status" className={cn(shell, className)}>
        <FreshnessPill value={status.slug === slug && status.error ? "error" : "loading"} />
      </section>
    );
  }

  if (data.coverage === "none") {
    return (
      <section
        aria-label="Live status"
        data-coverage="none"
        className={cn(shell, "text-muted-foreground grayscale", className)}
      >
        <FreshnessPill value={{ kind: "none" }} />
        <p className="min-w-0 truncate text-xs">
          Lift and trail status isn&apos;t wired up for {resortName} yet.
        </p>
      </section>
    );
  }

  const terrain = openTerrain(data);
  return (
    <section aria-label="Live status" data-coverage="live" className={cn(shell, className)}>
      <dl className="flex h-8 min-w-0 flex-wrap content-start gap-x-4 overflow-hidden">
        <Stat label="Lifts">{tally(terrain.lifts)}</Stat>
        <Stat label="Trails">{tally(terrain.trails)}</Stat>
        {terrain.openAcres !== null ? (
          <Stat label="Acres">{nf.format(Math.round(terrain.openAcres))}</Stat>
        ) : null}
        <Stat label="24h">{cm(terrain.new24hCm)}</Stat>
        <Stat label="Base">{cm(terrain.baseDepthCm)}</Stat>
      </dl>
      <FreshnessPill value={freshness(data, timezone, now)} />
    </section>
  );
}
