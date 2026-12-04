"use client";

import { OPENSKIDATA_ATTRIBUTION } from "@firstchair/geo";
import { ExternalLinkIcon, TagIcon, VideoIcon, WindIcon, XIcon } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

import { useResortScene } from "@/components/map/map-stage";
import { ShellPlaceholder } from "@/components/shell-placeholder";
import { detailStats, featureKindLabel, osmUrl } from "@/lib/map/feature-format";
import { nextWindPreference, type LayerKey, type WindPreference } from "@/lib/map/layer-state";
import {
  DIFFICULTIES,
  DIFFICULTY_LABEL,
  featureLabel,
  type Difficulty,
  type ResortFeature,
  type ResortFeatures,
} from "@/lib/map/resort-features";
import { LIFT_STATUS_LABEL, TRAIL_STATUS_LABEL, type FeatureLiveStatus } from "@/lib/status/live";
import { cn } from "@/lib/utils";
import type { WindHoldRisk } from "@/lib/wind/exposure";
import { useWindRisks, type WindOverlay } from "@/lib/wind/use-wind-overlay";

import { CamerasPanel } from "./cameras-panel";
import { ConditionsPanel } from "./conditions-panel";
import { DifficultySwatch, FeatureSwatch, LiftStatusSwatch, LiftSwatch } from "./feature-swatch";
import { LiftsPanel } from "./lifts-panel";

const heading = "font-mono text-[11px] tracking-widest text-muted-foreground uppercase";

/** The left rail: the pinned run or lift, alerts and conditions at the timeline moment, layer toggles, then the live lifts list. */
export function ResortRail() {
  const {
    features,
    hidden,
    toggleLayer,
    selected,
    select,
    status,
    focusLift,
    wind,
    setWindPreference,
    cameras,
  } = useResortScene();
  const index = status.index?.slug === features.features?.slug ? status.index : null;
  const windRisks = useWindRisks(wind);
  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto">
      {selected ? (
        <FeatureCard
          feature={selected}
          live={index?.byFeature.get(selected.id)}
          windRisk={windRisks.get(selected.id)}
          onClose={() => select(null)}
        />
      ) : null}
      <ConditionsPanel />
      {features.status === "ready" ? (
        <LayerToggles
          features={features.features}
          hidden={hidden}
          onToggle={toggleLayer}
          wind={wind}
          windAtRisk={windRisks.size}
          onWindPreference={setWindPreference}
          cameraCount={cameras.data?.cameras.length ?? 0}
        />
      ) : (
        <ShellPlaceholder
          label="Runs and lifts"
          note={
            features.status === "loading"
              ? "Loading OpenSkiData…"
              : "No run or lift data published for this resort yet."
          }
          className="h-auto flex-none py-6"
        />
      )}
      <LiftsPanel
        status={status}
        features={features.features}
        selectedId={selected?.id ?? null}
        onFocus={focusLift}
        windRisks={windRisks}
      />
      <CamerasPanel />
      {features.status === "ready" ? <DataCredit /> : null}
    </div>
  );
}

const [OSM, ODBL, OPENSKIMAP] = OPENSKIDATA_ATTRIBUTION.links;

function CreditLink({ link }: { link: { label: string; href: string } }) {
  return (
    <a
      href={link.href}
      target="_blank"
      rel="noopener"
      className="underline-offset-2 hover:text-foreground hover:underline"
    >
      {link.label}
    </a>
  );
}

function DataCredit() {
  return (
    <p className="px-1 text-[10px] leading-relaxed text-muted-foreground">
      Runs and lifts © <CreditLink link={OSM} /> (<CreditLink link={ODBL} />
      ), <CreditLink link={OPENSKIMAP} />
    </p>
  );
}

function countByDifficulty(features: ResortFeatures): Map<Difficulty, number> {
  const counts = new Map<Difficulty, number>();
  for (const r of features.runs) counts.set(r.difficulty, (counts.get(r.difficulty) ?? 0) + 1);
  return counts;
}

function LayerToggles({
  features,
  hidden,
  onToggle,
  wind,
  windAtRisk,
  onWindPreference,
  cameraCount,
}: {
  features: ResortFeatures;
  hidden: ReadonlySet<LayerKey>;
  onToggle: (key: LayerKey) => void;
  wind: WindOverlay;
  windAtRisk: number;
  onWindPreference: (preference: WindPreference) => void;
  cameraCount: number;
}) {
  const counts = countByDifficulty(features);
  const present = DIFFICULTIES.filter((d) => counts.has(d));
  return (
    <section aria-label="Map layers" className="flex flex-col gap-3 p-1">
      <div>
        <h2 className={heading}>
          Runs <span className="hud-numeric">{features.runs.length}</span>
        </h2>
        <ul className="mt-1.5 grid grid-cols-2 gap-1">
          {present.map((d) => (
            <li key={d}>
              <ToggleChip
                pressed={!hidden.has(d)}
                onClick={() => onToggle(d)}
                label={DIFFICULTY_LABEL[d]}
                count={counts.get(d)!}
                swatch={<DifficultySwatch difficulty={d} />}
              />
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h2 className={heading}>Overlays</h2>
        <ul className="mt-1.5 grid grid-cols-2 gap-1">
          <li>
            <ToggleChip
              pressed={!hidden.has("lifts")}
              onClick={() => onToggle("lifts")}
              label="Lifts"
              count={features.lifts.length}
              swatch={<LiftSwatch />}
            />
          </li>
          <li>
            <ToggleChip
              pressed={!hidden.has("labels")}
              onClick={() => onToggle("labels")}
              label="Labels"
              swatch={<TagIcon className="size-3 text-muted-foreground" aria-hidden />}
            />
          </li>
          {wind.model ? (
            <li>
              <ToggleChip
                pressed={wind.visible}
                onClick={() => onWindPreference(nextWindPreference(wind.visible, wind.autoOn))}
                label="Wind"
                count={wind.visible && windAtRisk > 0 ? windAtRisk : undefined}
                note={wind.preference === "auto" ? "auto" : undefined}
                title={
                  wind.preference === "auto"
                    ? `Wind particles, on automatically when the summit tops 25 km/h. ${wind.autoOn ? "On" : "Off"} for this day.`
                    : "Wind particles and lifts at risk of a wind hold"
                }
                swatch={<WindIcon className="size-3 text-muted-foreground" aria-hidden />}
              />
            </li>
          ) : null}
          {cameraCount > 0 ? (
            <li>
              <ToggleChip
                pressed={!hidden.has("cameras")}
                onClick={() => onToggle("cameras")}
                label="Cameras"
                count={cameraCount}
                title="Webcams standing where they are on the mountain, with their latest frame"
                swatch={<VideoIcon className="size-3 text-muted-foreground" aria-hidden />}
              />
            </li>
          ) : null}
        </ul>
      </div>
    </section>
  );
}

function ToggleChip({
  pressed,
  onClick,
  label,
  count,
  note,
  title,
  swatch,
}: {
  pressed: boolean;
  onClick: () => void;
  label: string;
  count?: number;
  note?: string;
  title?: string;
  swatch: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      title={title}
      className={cn(
        "flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        pressed
          ? "border-white/15 bg-white/5 text-foreground"
          : "border-transparent text-muted-foreground opacity-60 hover:opacity-100",
      )}
    >
      <span className="flex w-5 justify-center">{swatch}</span>
      <span className="flex-1 truncate">{label}</span>
      {note ? (
        <span className="font-mono text-[9px] tracking-wider text-muted-foreground uppercase">
          {note}
        </span>
      ) : null}
      {count !== undefined ? (
        <span className="hud-numeric text-[11px] text-muted-foreground">{count}</span>
      ) : null}
    </button>
  );
}

function LiveStatusLine({ live }: { live: FeatureLiveStatus }) {
  if (live.kind === "lift") {
    return (
      <p className="mt-1 flex items-center gap-1.5 text-xs font-medium">
        <LiftStatusSwatch status={live.status} />
        {LIFT_STATUS_LABEL[live.status]}
      </p>
    );
  }
  return (
    <p className="mt-1 text-xs font-medium">
      {TRAIL_STATUS_LABEL[live.status]}
      {live.groomed && live.status !== "groomed" ? " · Groomed" : ""}
    </p>
  );
}

function WindRiskLine({ risk }: { risk: WindHoldRisk }) {
  return (
    <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-amber-300">
      <WindIcon className="size-3.5" aria-hidden />
      Wind hold risk
      <span className="hud-numeric font-normal text-muted-foreground">
        gusts {Math.round(risk.gustKmh)} / {risk.thresholdKmh} km/h
      </span>
    </p>
  );
}

function FeatureCard({
  feature,
  live,
  windRisk,
  onClose,
}: {
  feature: ResortFeature;
  live: FeatureLiveStatus | undefined;
  windRisk: WindHoldRisk | undefined;
  onClose: () => void;
}) {
  const ref = useRef<HTMLElement>(null);
  const stats = detailStats(feature);
  const source = osmUrl(feature);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, [feature.id]);
  return (
    <section
      ref={ref}
      tabIndex={-1}
      aria-label={`${featureLabel(feature)} details`}
      className="rounded-md border border-primary/40 bg-primary/5 p-3 outline-none"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className={heading}>{feature.kind === "run" ? "Run" : "Lift"}</p>
          <h2 className="mt-0.5 truncate text-sm font-semibold">{featureLabel(feature)}</h2>
          <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <FeatureSwatch feature={feature} />
            {featureKindLabel(feature)}
          </p>
          {live ? <LiveStatusLine live={live} /> : null}
          {windRisk ? <WindRiskLine risk={windRisk} /> : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-1 text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
          title="Close (Esc)"
        >
          <XIcon className="size-4" aria-hidden />
          <span className="sr-only">Close details</span>
        </button>
      </div>
      {stats.length > 0 ? (
        <dl className="hud-numeric mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
          {stats.map((s) => (
            <div key={s.label}>
              <dt className="text-[10px] tracking-wider text-muted-foreground uppercase">
                {s.label}
              </dt>
              <dd>{s.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {source ? (
        <a
          href={source}
          target="_blank"
          rel="noopener"
          className="mt-3 inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground hover:text-foreground"
        >
          OSM {feature.id}
          <ExternalLinkIcon className="size-3" aria-hidden />
        </a>
      ) : null}
    </section>
  );
}
