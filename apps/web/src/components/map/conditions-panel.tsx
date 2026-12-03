"use client";

import { getResort } from "@firstchair/resorts";
import { CloudSnowIcon, ExternalLinkIcon, MountainSnowIcon, TriangleAlertIcon } from "lucide-react";
import { memo, type ReactNode } from "react";

import { useResortScene } from "@/components/map/map-stage";
import type {
  Conditions,
  ConditionsAlert,
  ConditionsSource,
  Reading,
  ReportStatus,
  SnowfallDay,
  UnitSystem,
} from "@/lib/conditions/schema";
import {
  formatElevation,
  formatSnow,
  formatTemperature,
  speedUnit,
  speedValue,
} from "@/lib/conditions/units";
import { STORM_HORIZON_HOURS } from "@/lib/conditions/storm";
import { useConditions } from "@/lib/conditions/use-conditions";
import { useUnitSystem } from "@/lib/conditions/use-units";
import { timelineStore, type TimelineRange, type TimelineState } from "@/lib/timeline/store";
import { formatMoment, rangePercent } from "@/lib/timeline/ticks";
import { useTimeline } from "@/lib/timeline/use-timeline";
import { cn } from "@/lib/utils";

const heading = "font-mono text-[11px] tracking-widest text-muted-foreground uppercase";
const label = "font-mono text-[9px] tracking-widest text-muted-foreground uppercase";

const HOUR_MS = 60 * 60 * 1000;
/** The strip's full height in centimeters a day, at least, so a dusting doesn't fill it. */
const STRIP_MIN_SCALE_CM = 10;

const SOURCE_TAG: Record<ConditionsSource, string> = {
  "resort-report": "report",
  "open-meteo": "model",
  snotel: "SNOTEL",
  nws: "NWS",
};

const timeFormats = new Map<string, Intl.DateTimeFormat>();
const dayFormats = new Map<string, Intl.DateTimeFormat>();

function cachedFormat(
  map: Map<string, Intl.DateTimeFormat>,
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
) {
  let f = map.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone, ...options });
    map.set(timeZone, f);
  }
  return f;
}

/** "Fri 2 PM" in the resort's time zone. */
const shortMoment = (iso: string, timeZone: string) =>
  cachedFormat(timeFormats, timeZone, { weekday: "short", hour: "numeric" }).format(
    Date.parse(iso),
  );

/** "Dec 1, 5:00 AM" in the resort's time zone. */
const reportMoment = (iso: string, timeZone: string) =>
  cachedFormat(dayFormats, timeZone, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(Date.parse(iso));

function sourceTitle(reading: Reading, resortName: string, timeZone: string): string {
  switch (reading.source) {
    case "resort-report":
      return `${resortName} snow report, ${reportMoment(reading.at, timeZone)}`;
    case "open-meteo":
      return `Open-Meteo model estimate${reading.point ? ` at the ${reading.point} point` : ""}`;
    case "snotel":
      return `NRCS SNOTEL station ${reading.stationId ?? ""}, ${reading.at}`.trim();
    case "nws":
      return "National Weather Service";
    default: {
      const unreachable: never = reading.source;
      return unreachable;
    }
  }
}

function SourceTag({ source, title }: { source: ConditionsSource; title?: string }) {
  return (
    <span
      data-testid="source"
      title={title}
      className="rounded-sm border border-white/10 px-0.5 font-mono text-[8px] leading-tight tracking-wider text-muted-foreground uppercase"
    >
      {SOURCE_TAG[source]}
    </span>
  );
}

type Ctx = { system: UnitSystem; resortName: string; timeZone: string };

/** A number in grey when it is a model estimate, with its source beside it. */
function Value({
  reading,
  format,
  ctx,
  testId,
  big,
}: {
  reading: Reading;
  format: (value: number) => string;
  ctx: Ctx;
  testId?: string;
  big?: boolean;
}) {
  return (
    <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
      <span
        data-testid={testId}
        data-source={reading.source}
        className={cn(
          "hud-numeric font-semibold",
          big ? "text-base" : "text-xs",
          reading.estimate && "text-muted-foreground",
        )}
      >
        {format(reading.value)}
      </span>
      <SourceTag
        source={reading.source}
        title={sourceTitle(reading, ctx.resortName, ctx.timeZone)}
      />
    </span>
  );
}

/** Why a report row has no number, in the panel's words. */
function missingReport(status: ReportStatus, loading: boolean): string {
  switch (status) {
    case "reported":
      return "not reported";
    case "no-adapter":
    case "no-report":
      return "no resort report";
    case "not-at-moment":
      return "report is for now";
    case "unavailable":
      return loading ? "loading report…" : "report unavailable";
    default: {
      const unreachable: never = status;
      return unreachable;
    }
  }
}

function Missing({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <span data-testid={testId} className="text-[11px] whitespace-nowrap text-muted-foreground/80">
      {children}
    </span>
  );
}

function UnitToggle({
  system,
  onChange,
}: {
  system: UnitSystem;
  onChange: (system: UnitSystem) => void;
}) {
  const options: [UnitSystem, string, string][] = [
    ["imperial", "in · °F", "Inches, Fahrenheit, mph"],
    ["metric", "cm · °C", "Centimeters, Celsius, km/h"],
  ];
  return (
    <div role="group" aria-label="Units" className="flex rounded-md border border-border">
      {options.map(([value, text, title]) => (
        <button
          key={value}
          type="button"
          aria-pressed={system === value}
          title={title}
          onClick={() => onChange(value)}
          className={cn(
            "hud-numeric px-1.5 py-0.5 text-[10px] text-muted-foreground outline-none first:rounded-l-md last:rounded-r-md hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50",
            system === value && "bg-accent text-foreground",
          )}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

const ALERT_TONE = {
  winter: "border-sky-300/40 bg-sky-400/10",
  wind: "border-status-hold/40 bg-status-hold/10",
  avalanche: "border-red-400/50 bg-red-500/15",
} as const;

/** NWS winter storm, wind, and avalanche alerts, above the panel. Renders nothing outside the US or with none. */
export function AlertsBanner({
  conditions,
  timeZone,
}: {
  conditions: Conditions | null;
  timeZone: string;
}) {
  if (!conditions?.alerts.supported || conditions.alerts.items.length === 0) return null;
  return (
    <section aria-label="Weather alerts" className="flex flex-col gap-1.5">
      {conditions.alerts.items.map((alert) => (
        <AlertCard key={alert.id} alert={alert} at={conditions.at} timeZone={timeZone} />
      ))}
    </section>
  );
}

function AlertWindow({
  alert,
  at,
  timeZone,
}: {
  alert: ConditionsAlert;
  at: string;
  timeZone: string;
}) {
  const upcoming = alert.onsetAt !== null && Date.parse(alert.onsetAt) > Date.parse(at);
  if (!upcoming && !alert.endsAt) return null;
  return (
    <span className="text-[11px] font-normal text-muted-foreground">
      {upcoming ? `from ${shortMoment(alert.onsetAt!, timeZone)}` : null}
      {upcoming && alert.endsAt ? " " : null}
      {alert.endsAt ? `${upcoming ? "to" : "until"} ${shortMoment(alert.endsAt, timeZone)}` : null}
    </span>
  );
}

function AlertCard({
  alert,
  at,
  timeZone,
}: {
  alert: ConditionsAlert;
  at: string;
  timeZone: string;
}) {
  return (
    <article
      data-kind={alert.kind}
      className={cn("rounded-md border px-2.5 py-2 text-xs", ALERT_TONE[alert.kind])}
    >
      <div className="flex items-start gap-2">
        <TriangleAlertIcon
          className={cn(
            "mt-0.5 size-3.5 shrink-0",
            alert.kind === "avalanche" ? "text-red-300" : "text-status-hold",
          )}
          aria-hidden
        />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-baseline gap-x-1.5 font-semibold">
            {alert.event}
            <AlertWindow alert={alert} at={at} timeZone={timeZone} />
          </p>
          <a
            href={alert.officeUrl}
            target="_blank"
            rel="noopener"
            title={alert.headline ?? undefined}
            className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          >
            {alert.senderName ?? "National Weather Service"}
            <ExternalLinkIcon className="size-3" aria-hidden />
          </a>
        </div>
        <SourceTag source="nws" title="National Weather Service alert" />
      </div>
    </article>
  );
}

const NEW_SNOW = [
  ["h24", "24h"],
  ["h48", "48h"],
  ["d7", "7 days"],
] as const;

function NextStormLine({ conditions, ctx }: { conditions: Conditions; ctx: Ctx }) {
  const { nextStorm: storm, at } = conditions;
  let text: ReactNode;
  switch (storm.kind) {
    case "storm": {
      const hours = Math.round((Date.parse(storm.endsAt) - Date.parse(storm.startsAt)) / HOUR_MS);
      text = (
        <>
          <span className="font-semibold text-foreground">
            {shortMoment(storm.startsAt, ctx.timeZone)}
          </span>
          {" · "}~{formatSnow(storm.total, ctx.system)} over {hours} h
        </>
      );
      break;
    }
    case "dry":
      text = (
        <>
          {Date.parse(storm.through) - Date.parse(at) >= (STORM_HORIZON_HOURS - 1) * HOUR_MS
            ? "Next 3 days look dry"
            : `Dry through ${shortMoment(storm.through, ctx.timeZone)}, the end of the forecast`}
          {storm.total >= 0.5 ? ` · flurries ~${formatSnow(storm.total, ctx.system)}` : ""}
        </>
      );
      break;
    case "unknown":
      text = conditions.isNow ? "No forecast yet" : "No forecast past this moment";
      break;
    default: {
      const unreachable: never = storm;
      return unreachable;
    }
  }
  return (
    <div
      data-testid="next-storm"
      data-kind={storm.kind}
      className="flex items-center gap-2 rounded-md border border-white/10 bg-white/[0.03] px-2 py-1.5"
    >
      <CloudSnowIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className={label}>Next storm</p>
        <p className="text-xs text-muted-foreground">{text}</p>
      </div>
      {storm.kind === "unknown" ? null : (
        <SourceTag
          source="open-meteo"
          title={`Open-Meteo forecast at the ${storm.point} point: the first 12 hours with more than 5 cm`}
        />
      )}
    </div>
  );
}

const selectT = (s: TimelineState) => s.t.getTime();
const selectRange = (s: TimelineState) => s.range;

function StripCursor({ range }: { range: TimelineRange }) {
  const t = useTimeline(selectT);
  return (
    <div
      aria-hidden
      data-testid="strip-cursor"
      className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full bg-foreground shadow-[0_0_6px_rgba(255,255,255,0.7)]"
      style={{ left: `${rangePercent(range, t)}%` }}
    />
  );
}

/**
 * Daily modeled snowfall, seven days back and three ahead, on the snow timeline's axis: the same 168 and 72 hours
 * either side of now, so each bar sits over the stretch of track it sums. A bar moves the timeline to the end of its
 * day; the cursor follows the timeline.
 */
const SnowfallStrip = memo(function SnowfallStrip({
  days,
  system,
}: {
  days: readonly SnowfallDay[];
  system: UnitSystem;
}) {
  const range = useTimeline(selectRange);
  if (days.length === 0) return null;
  const max = Math.max(STRIP_MIN_SCALE_CM, ...days.map((d) => d.snowfall));
  const nowPct = rangePercent(range, range.now);
  return (
    <figure aria-label="Daily snowfall" className="flex flex-col gap-1">
      <div className="relative h-14" data-testid="snowfall-strip">
        <div
          aria-hidden
          className="absolute inset-y-0 right-0 rounded-r-sm bg-[repeating-linear-gradient(135deg,rgb(255_255_255/0.1)_0_2px,transparent_2px_7px)]"
          style={{ left: `${nowPct}%` }}
        />
        <div
          aria-hidden
          className="absolute inset-y-0 w-px bg-primary/70"
          style={{ left: `${nowPct}%` }}
        />
        {days.map((day) => {
          const from = Date.parse(day.from);
          const to = Date.parse(day.to);
          const left = rangePercent(range, from);
          const width = rangePercent(range, to) - left;
          const amount = formatSnow(day.snowfall, system);
          return (
            <button
              key={day.from}
              type="button"
              data-forecast={day.forecast || undefined}
              aria-label={`${day.forecast ? "Forecast" : "Snowfall"} ${amount}, ${day.forecast ? "the 24 hours ending" : "24 hours to"} ${new Date(to).toUTCString()}; show on the timeline`}
              title={`${amount}${day.forecast ? " forecast" : ""}`}
              onClick={() => {
                timelineStore.pause();
                timelineStore.setTime(to, "scrub");
              }}
              className="group absolute inset-y-0 flex flex-col justify-end px-px outline-none focus-visible:ring-[2px] focus-visible:ring-ring/50"
              style={{ left: `${left}%`, width: `${width}%` }}
            >
              {day.snowfall >= 0.5 ? (
                <span className="hud-numeric mb-0.5 text-center text-[9px] leading-none text-muted-foreground group-hover:text-foreground">
                  {amount}
                </span>
              ) : null}
              <span
                className={cn(
                  "block w-full rounded-t-[2px]",
                  day.forecast ? "bg-[rgb(214_228_255/0.45)]" : "bg-[rgb(214_228_255/0.85)]",
                )}
                style={{
                  height: `${Math.max(day.snowfall > 0 ? 2 : 1, (day.snowfall / max) * 70)}%`,
                }}
              />
            </button>
          );
        })}
        <StripCursor range={range} />
      </div>
      <figcaption className="relative h-3 font-mono text-[9px] leading-none tracking-wider text-muted-foreground uppercase">
        <span className="absolute left-0">7 days</span>
        <span
          className="absolute -translate-x-1/2 font-semibold text-primary"
          style={{ left: `${nowPct}%` }}
        >
          Now
        </span>
        <span className="absolute right-0">3 days</span>
      </figcaption>
    </figure>
  );
});

function ReportFooter({
  conditions,
  loading,
  ctx,
}: {
  conditions: Conditions;
  loading: boolean;
  ctx: Ctx;
}) {
  const { report } = conditions;
  const fallback = conditions.baseDepth.snotel ? "model and SNOTEL only" : "model only";
  let text: ReactNode;
  switch (report.status) {
    case "reported":
      text = (
        <>
          Resort report {report.observedAt ? reportMoment(report.observedAt, ctx.timeZone) : ""}
          {report.stale ? <span className="ml-1 text-status-hold">stale</span> : null}
        </>
      );
      break;
    case "not-at-moment":
      text = "Resort report describes now; the model fills in other moments";
      break;
    case "no-adapter":
      text = `No resort report for ${ctx.resortName} yet: ${fallback}`;
      break;
    case "no-report":
      text = `No resort report yet: ${fallback}`;
      break;
    case "unavailable":
      text = loading ? "Loading the resort report…" : "Resort report unavailable";
      break;
    default: {
      const unreachable: never = report.status;
      return unreachable;
    }
  }
  return (
    <p
      data-testid="report-status"
      data-status={report.status}
      className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-muted-foreground"
    >
      <span>{text}</span>
      {report.url && report.status !== "no-adapter" ? (
        <a
          href={report.url}
          target="_blank"
          rel="noopener"
          className="inline-flex items-center gap-0.5 underline-offset-2 hover:text-foreground hover:underline"
        >
          snow report
          <ExternalLinkIcon className="size-2.5" aria-hidden />
        </a>
      ) : null}
    </p>
  );
}

function MomentLine({ conditions, timeZone }: { conditions: Conditions; timeZone: string }) {
  const at = Date.parse(conditions.at);
  const forecast = at > Date.parse(conditions.now);
  return (
    <div className="flex items-center gap-2">
      <time
        dateTime={conditions.at}
        data-testid="conditions-moment"
        className="hud-numeric truncate text-[11px] text-muted-foreground"
      >
        {formatMoment(at, timeZone)}
      </time>
      <span
        data-testid="conditions-phase"
        className={cn(
          "rounded-sm px-1 font-mono text-[9px] tracking-widest uppercase",
          conditions.isNow
            ? "bg-primary/15 text-primary"
            : forecast
              ? "bg-status-hold/15 text-status-hold"
              : "bg-white/5 text-muted-foreground",
        )}
      >
        {conditions.isNow ? "Now" : forecast ? "Forecast" : "Past"}
      </span>
    </div>
  );
}

function ConditionsBody({
  conditions,
  loading,
  ctx,
}: {
  conditions: Conditions;
  loading: boolean;
  ctx: Ctx;
}) {
  const snow = (v: number) => formatSnow(v, ctx.system);
  const missing = missingReport(conditions.report.status, loading);
  const { baseDepth, seasonTotal, surface, elevations, freezingLevel } = conditions;
  const unit = speedUnit(ctx.system);
  return (
    <>
      <MomentLine conditions={conditions} timeZone={ctx.timeZone} />
      <div>
        <p className={label}>New snow</p>
        <dl className="mt-1 grid grid-cols-3 gap-2">
          {NEW_SNOW.map(([key, name]) => {
            const total = conditions.newSnow[key];
            const reading = total.report ?? total.model;
            return (
              <div key={key} className="flex flex-col">
                <dt className="font-mono text-[10px] text-muted-foreground">{name}</dt>
                <dd className="flex flex-col">
                  {reading ? (
                    <Value
                      reading={reading}
                      format={snow}
                      ctx={ctx}
                      testId={`new-snow-${key}`}
                      big
                    />
                  ) : (
                    <span
                      data-testid={`new-snow-${key}`}
                      className="hud-numeric text-base text-muted-foreground"
                    >
                      —
                    </span>
                  )}
                  {total.report ? null : (
                    <Missing testId={`new-snow-${key}-note`}>{missing}</Missing>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>
      <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1.5 text-xs">
        <dt className={label}>Base depth</dt>
        <dd className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          {baseDepth.report ? (
            <Value reading={baseDepth.report} format={snow} ctx={ctx} testId="base-depth-report" />
          ) : (
            <Missing testId="base-depth-report">{missing}</Missing>
          )}
          {baseDepth.snotel ? (
            <Value reading={baseDepth.snotel} format={snow} ctx={ctx} testId="base-depth-snotel" />
          ) : (
            <Missing testId="base-depth-snotel">no SNOTEL</Missing>
          )}
        </dd>
        <dt className={label}>Season</dt>
        <dd>
          {seasonTotal ? (
            <Value reading={seasonTotal} format={snow} ctx={ctx} testId="season-total" />
          ) : (
            <Missing testId="season-total">{missing}</Missing>
          )}
        </dd>
        <dt className={label}>Surface</dt>
        <dd className="min-w-0">
          {surface ? (
            <span className="inline-flex items-baseline gap-1">
              <span data-testid="surface" className="truncate font-medium">
                {surface.value}
              </span>
              <SourceTag
                source="resort-report"
                title={`${ctx.resortName} snow report, ${reportMoment(surface.at, ctx.timeZone)}`}
              />
            </span>
          ) : (
            <Missing testId="surface">
              {conditions.report.status === "reported" ? "not reported" : missing}
            </Missing>
          )}
        </dd>
      </dl>
      {elevations.length > 0 ? (
        <table className="w-full text-xs" aria-label="Temperature and wind by elevation">
          <thead>
            <tr className={cn(label, "text-left")}>
              <th className="pb-0.5 font-normal">Elevation</th>
              <th className="pb-0.5 font-normal">Temp</th>
              <th className="pb-0.5 font-normal">Wind {unit}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {elevations.map((e) => (
              <tr key={e.point} data-testid={`elevation-${e.point}`}>
                <td className="py-0.5 pr-2 whitespace-nowrap">
                  <span className="capitalize">{e.point}</span>{" "}
                  <span className="hud-numeric text-[10px] text-muted-foreground">
                    {formatElevation(e.elevation, ctx.system)}
                  </span>
                </td>
                <td
                  data-testid={`temp-${e.point}`}
                  className="hud-numeric py-0.5 pr-2 font-semibold text-muted-foreground"
                >
                  {e.temperature ? formatTemperature(e.temperature.value, ctx.system) : "—"}
                </td>
                <td
                  data-testid={`wind-${e.point}`}
                  className="hud-numeric py-0.5 pr-1 whitespace-nowrap text-muted-foreground"
                >
                  {e.wind ? (
                    <>
                      <span className="font-semibold">
                        {e.wind.compass} {speedValue(e.wind.speed, ctx.system)}
                      </span>
                      <span className="text-[10px]"> g{speedValue(e.wind.gust, ctx.system)}</span>
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                <td className="py-0.5 text-right">
                  {e.temperature || e.wind ? (
                    <SourceTag
                      source="open-meteo"
                      title={`Open-Meteo model at the ${e.point} point, ${formatElevation(e.elevation, ctx.system)}`}
                    />
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {freezingLevel ? (
        <p className="flex items-baseline gap-2 text-xs">
          <span className={label}>Freezing level</span>
          <Value
            reading={freezingLevel}
            format={(m) => formatElevation(Math.round(m), ctx.system)}
            ctx={ctx}
            testId="freezing-level"
          />
        </p>
      ) : null}
      <NextStormLine conditions={conditions} ctx={ctx} />
      <SnowfallStrip days={conditions.snowfall.days} system={ctx.system} />
      <ReportFooter conditions={conditions} loading={loading} ctx={ctx} />
    </>
  );
}

/**
 * The left rail's "what's it like today" answer at the timeline moment: NWS alerts above, then new snow (the resort's
 * report first, the model in grey where the report is missing), base depth beside the nearest SNOTEL station, season
 * total, surface, temperature and wind at base and summit, freezing level, the next storm, and daily snowfall on the
 * timeline's axis. Every number carries its source.
 */
export function ConditionsPanel() {
  const { weather, status } = useResortScene();
  const resort = weather.slug ? getResort(weather.slug) : undefined;
  const conditions = useConditions(resort, weather, status);
  const fallback = conditions?.defaultUnitSystem ?? "imperial";
  const [system, setSystem] = useUnitSystem(fallback);
  const timeZone = resort?.timezone ?? "UTC";
  const ctx: Ctx = { system, resortName: resort?.name ?? "", timeZone };

  return (
    <>
      <AlertsBanner conditions={conditions} timeZone={timeZone} />
      <section
        aria-label="Conditions"
        data-units={system}
        className="flex flex-col gap-2.5 rounded-md border border-white/10 bg-white/[0.02] p-2"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className={cn(heading, "flex items-center gap-1.5")}>
            <MountainSnowIcon className="size-3.5" aria-hidden />
            Conditions
          </h2>
          <UnitToggle system={system} onChange={setSystem} />
        </div>
        {conditions ? (
          <ConditionsBody conditions={conditions} loading={status.loading} ctx={ctx} />
        ) : (
          <p className="py-2 text-xs text-muted-foreground">
            {weather.error ? "Weather unavailable." : "Loading conditions…"}
          </p>
        )}
      </section>
    </>
  );
}
