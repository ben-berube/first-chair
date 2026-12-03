"use client";

import type { ResortFeatures } from "@/lib/map/resort-features";
import { groupLifts, LIFT_STATUS_LABEL } from "@/lib/status/live";
import type { ResortStatusState } from "@/lib/status/use-resort-status";
import type { LiveLift } from "@/lib/status/snapshots";
import { cn } from "@/lib/utils";
import type { WindHoldRisk } from "@/lib/wind/exposure";

import { LiftStatusSwatch } from "./feature-swatch";
import { WindBadge } from "./wind-badge";

const heading = "font-mono text-[11px] tracking-widest text-muted-foreground uppercase";

function Note({ children }: { children: string }) {
  return <p className="px-1 py-2 text-xs text-muted-foreground">{children}</p>;
}

/**
 * Every lift in the resort's feed, grouped by status. A lift drawn on the map flies the camera to its bottom station;
 * one that matched nothing on the map is still listed, tagged, so nothing in the feed is silently dropped. Lifts the wind
 * layer flags at the timeline moment carry its badge.
 */
export function LiftsPanel({
  status,
  features,
  selectedId,
  onFocus,
  windRisks,
}: {
  status: ResortStatusState;
  features: ResortFeatures | null;
  selectedId: string | null;
  onFocus: (featureId: string) => void;
  windRisks?: ReadonlyMap<string, WindHoldRisk>;
}) {
  const data = status.data;
  const open = data?.lifts.filter((l) => l.status === "open").length ?? 0;
  return (
    <section aria-label="Lifts" className="flex flex-col gap-2 p-1">
      <h2 className={heading}>
        Lifts
        {data?.lifts.length ? (
          <span className="hud-numeric ml-2 normal-case">
            {open}/{data.lifts.length} open
          </span>
        ) : null}
      </h2>
      {!data ? (
        <Note>
          {status.error ? "Live status is unavailable right now." : "Loading live status…"}
        </Note>
      ) : data.coverage === "none" ? (
        <Note>No live lift feed for this resort yet.</Note>
      ) : data.lifts.length === 0 ? (
        <Note>No lifts in the latest report.</Note>
      ) : (
        groupLifts(data.lifts).map((group) => (
          <div key={group.status} data-status={group.status}>
            <h3 className="flex items-center gap-1.5 px-1 text-[11px] font-medium text-muted-foreground">
              <LiftStatusSwatch status={group.status} />
              {LIFT_STATUS_LABEL[group.status]}
              <span className="hud-numeric">{group.lifts.length}</span>
            </h3>
            <ul className="mt-1 flex flex-col">
              {group.lifts.map((lift) => (
                <li key={lift.sourceId}>
                  <LiftRow
                    lift={lift}
                    onMap={Boolean(lift.featureId && features?.byId.has(lift.featureId))}
                    selected={lift.featureId !== undefined && lift.featureId === selectedId}
                    onFocus={onFocus}
                    windRisk={windRisks ? worstRisk(lift, windRisks) : undefined}
                  />
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </section>
  );
}

/** A feed lift can cover several mapped segments; it shows the strongest gust among them. */
function worstRisk(
  lift: LiveLift,
  risks: ReadonlyMap<string, WindHoldRisk>,
): WindHoldRisk | undefined {
  let worst: WindHoldRisk | undefined;
  for (const id of lift.featureIds ?? (lift.featureId ? [lift.featureId] : [])) {
    const r = risks.get(id);
    if (r && (!worst || r.gustKmh > worst.gustKmh)) worst = r;
  }
  return worst;
}

function LiftRow({
  lift,
  onMap,
  selected,
  onFocus,
  windRisk,
}: {
  lift: LiveLift;
  onMap: boolean;
  selected: boolean;
  onFocus: (featureId: string) => void;
  windRisk: WindHoldRisk | undefined;
}) {
  const detail =
    lift.status === "hold" && lift.raw && lift.raw.toLowerCase() !== "hold" ? lift.raw : null;
  const content = (
    <>
      <span className="min-w-0 flex-1 truncate">{lift.name}</span>
      {detail ? <span className="truncate text-[11px] text-status-hold">{detail}</span> : null}
      {windRisk ? <WindBadge risk={windRisk} /> : null}
      {lift.waitMinutes !== undefined && lift.status === "open" ? (
        <span className="hud-numeric text-[11px] text-muted-foreground">
          {lift.waitMinutes} min
        </span>
      ) : null}
      {onMap ? null : (
        <span className="rounded border border-white/10 px-1 text-[10px] whitespace-nowrap text-muted-foreground">
          not on map
        </span>
      )}
    </>
  );
  const row = "flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs";
  if (!onMap || !lift.featureId) {
    return <div className={cn(row, "text-muted-foreground")}>{content}</div>;
  }
  const featureId = lift.featureId;
  return (
    <button
      type="button"
      onClick={() => onFocus(featureId)}
      aria-current={selected || undefined}
      title={`Show ${lift.name} on the map`}
      className={cn(
        row,
        "outline-none hover:bg-white/5 focus-visible:ring-[3px] focus-visible:ring-ring/50",
        selected && "bg-primary/10 text-foreground",
      )}
    >
      {content}
    </button>
  );
}
