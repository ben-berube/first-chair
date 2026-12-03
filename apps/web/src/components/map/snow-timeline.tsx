"use client";

import { PauseIcon, PlayIcon } from "lucide-react";
import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { useResortScene } from "@/components/map/map-stage";
import { SNOW_FULL_CM, SNOW_LOOK } from "@/lib/map/snow-tint";
import {
  timelineStore,
  TIMELINE_SPEEDS,
  type TimelineRange,
  type TimelineState,
} from "@/lib/timeline/store";
import {
  dayLabels,
  formatMoment,
  hourTicks,
  rangePercent,
  timeAtFraction,
  valueNear,
} from "@/lib/timeline/ticks";
import { useTimeline } from "@/lib/timeline/use-timeline";
import { cn } from "@/lib/utils";
import type { WeatherHour } from "@/lib/weather/read";

const HOUR_MS = 60 * 60 * 1000;
/** The sparkline's full height in centimeters an hour, at least, so flurries don't look like a blizzard. */
const SPARK_MIN_SCALE_CM = 2;
const PAGE_HOURS = 24;

const noopSubscribe = () => () => {};
/** The timeline's moment comes from the browser clock and the URL, so it renders only after hydration. */
const useMounted = () =>
  useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );

const selectRange = (s: TimelineState) => s.range;
const selectT = (s: TimelineState) => s.t.getTime();
const selectPlaying = (s: TimelineState) => s.playing;
const selectSpeed = (s: TimelineState) => s.speed;

/** Keys that belong to whatever has focus rather than to the timeline. */
const OWN_KEYS_SELECTOR =
  "input, textarea, select, [contenteditable=true], [role=dialog], [role=slider], [role=listbox], .maplibregl-map";

function stepFor(e: { key: string; shiftKey: boolean }): number | null {
  if (e.key === "ArrowRight") return e.shiftKey ? 6 : 1;
  if (e.key === "ArrowLeft") return e.shiftKey ? -6 : -1;
  return null;
}

const cm = (v: number | null) => (v === null ? "—" : `${Math.round(v)} cm`);
const celsius = (v: number | null) => (v === null ? "—" : `${Math.round(v)}°C`);

/**
 * The snow timeline: 7 days back and 72 hours forward, with hourly summit snowfall behind the track, day labels in
 * the resort's time zone, play at 1x, 4x, or 12x, and the snow and summit temperature as of the scrubbed moment.
 * Left and right step an hour anywhere on the page; Shift steps six.
 */
export function SnowTimeline({ slug, timezone }: { slug: string; timezone: string }) {
  const mounted = useMounted();
  const { weather } = useResortScene();
  const data = weather.slug === slug ? weather.data : null;
  const summit = data?.points.find((p) => p.point === "summit") ?? null;

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const step = stepFor(e);
      if (step === null) return;
      if ((e.target as Element | null)?.closest?.(OWN_KEYS_SELECTOR)) return;
      e.preventDefault();
      timelineStore.pause();
      timelineStore.step(step);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!mounted) return <div aria-hidden className="h-full" />;

  const status = !data
    ? weather.error
      ? "weather unavailable"
      : "loading weather…"
    : !summit || summit.hourly.length === 0
      ? "no weather yet"
      : null;

  return (
    <div className="flex h-full items-center gap-3">
      <PlayControls />
      <Track timezone={timezone} hours={summit?.hourly ?? null} status={status} />
      <Readout timezone={timezone} hours={summit?.hourly ?? null} />
      <Legend />
    </div>
  );
}

function PlayControls() {
  const playing = useTimeline(selectPlaying);
  const speed = useTimeline(selectSpeed);
  return (
    <div className="flex shrink-0 items-center gap-2">
      <button
        type="button"
        onClick={() => timelineStore.toggle()}
        aria-label={playing ? "Pause timeline" : "Play timeline"}
        className="flex size-9 items-center justify-center rounded-md bg-primary/15 text-primary outline-none hover:bg-primary/25 focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {playing ? (
          <PauseIcon className="size-4 fill-current" aria-hidden />
        ) : (
          <PlayIcon className="size-4 fill-current" aria-hidden />
        )}
      </button>
      <div
        role="group"
        aria-label="Playback speed"
        className="flex rounded-md border border-border"
      >
        {TIMELINE_SPEEDS.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={speed === s}
            onClick={() => timelineStore.setSpeed(s)}
            className={cn(
              "hud-numeric px-1.5 py-1 text-[11px] text-muted-foreground outline-none first:rounded-l-md last:rounded-r-md hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50",
              speed === s && "bg-accent text-foreground",
            )}
          >
            {s}×
          </button>
        ))}
      </div>
    </div>
  );
}

function Track({
  timezone,
  hours,
  status,
}: {
  timezone: string;
  hours: readonly WeatherHour[] | null;
  status: string | null;
}) {
  const range = useTimeline(selectRange);
  const t = useTimeline(selectT);
  const trackRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const ticks = useMemo(() => hourTicks(range, timezone), [range, timezone]);
  const days = useMemo(() => dayLabels(ticks, timezone), [ticks, timezone]);
  const nowPct = rangePercent(range, range.now);
  const tPct = rangePercent(range, t);

  const scrubTo = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    timelineStore.setTime(timeAtFraction(range, (clientX - rect.left) / rect.width), "scrub");
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus();
    dragging.current = true;
    timelineStore.pause();
    scrubTo(e.clientX);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragging.current) scrubTo(e.clientX);
  };
  const endDrag = () => {
    dragging.current = false;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = stepFor(e);
    let handled = true;
    if (step !== null) {
      timelineStore.pause();
      timelineStore.step(step);
    } else if (e.key === "PageUp" || e.key === "PageDown") {
      timelineStore.pause();
      timelineStore.step(e.key === "PageUp" ? PAGE_HOURS : -PAGE_HOURS);
    } else if (e.key === "Home" || e.key === "End") {
      timelineStore.pause();
      timelineStore.setTime(e.key === "Home" ? range.from : range.to, "scrub");
    } else if (e.key === " ") {
      timelineStore.toggle();
    } else {
      handled = false;
    }
    if (handled) e.preventDefault();
  };

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col">
      <div aria-hidden className="relative h-3.5 shrink-0">
        {days.map((d) => (
          <span
            key={d.ms}
            className="absolute top-0 pl-1 font-mono text-[10px] leading-none tracking-wide whitespace-nowrap text-muted-foreground uppercase"
            style={{ left: `${rangePercent(range, d.ms)}%` }}
          >
            {d.label}
          </span>
        ))}
        <span
          className="absolute top-0 -translate-x-1/2 font-mono text-[10px] leading-none font-semibold text-primary"
          style={{ left: `${nowPct}%` }}
        >
          NOW
        </span>
      </div>
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Snow timeline"
        aria-valuemin={range.from}
        aria-valuemax={range.to}
        aria-valuenow={t}
        aria-valuetext={`${formatMoment(t, timezone)}${t > range.now ? ", forecast" : ""}`}
        data-testid="timeline-track"
        data-t={new Date(t).toISOString()}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={onKeyDown}
        className="relative min-h-0 flex-1 cursor-pointer touch-none rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        <TrackBackground range={range} ticks={ticks} days={days} hours={hours} />
        {status ? (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[11px] text-muted-foreground">
            {status}
          </span>
        ) : null}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 w-px bg-primary/70"
          style={{ left: `${nowPct}%` }}
        />
        <div
          aria-hidden
          data-testid="timeline-thumb"
          className="pointer-events-none absolute inset-y-[-3px] w-0.5 -translate-x-1/2 rounded-full bg-foreground shadow-[0_0_6px_rgba(255,255,255,0.7)]"
          style={{ left: `${tPct}%` }}
        >
          <span className="absolute -top-1 left-1/2 size-2 -translate-x-1/2 rounded-full bg-foreground" />
        </div>
      </div>
    </div>
  );
}

/** One bar per hour of snowfall, spanning the hour it fell in, in track hours from the start of the range. */
function sparkBars(hours: readonly WeatherHour[] | null, range: TimelineRange) {
  if (!hours) return [];
  const max = Math.max(SPARK_MIN_SCALE_CM, ...hours.map((h) => h.snowfallCm ?? 0));
  return hours
    .filter((h) => (h.snowfallCm ?? 0) > 0)
    .map((h) => {
      const end = Date.parse(h.ts);
      return {
        key: h.ts,
        x: (end - HOUR_MS - range.from) / HOUR_MS,
        height: ((h.snowfallCm ?? 0) / max) * 0.8,
        forecast: end > range.now,
      };
    });
}

const TrackBackground = memo(function TrackBackground({
  range,
  ticks,
  days,
  hours,
}: {
  range: TimelineRange;
  ticks: ReturnType<typeof hourTicks>;
  days: ReturnType<typeof dayLabels>;
  hours: readonly WeatherHour[] | null;
}) {
  const spanH = (range.to - range.from) / HOUR_MS;
  const x = (ms: number) => (ms - range.from) / HOUR_MS;
  const nowPct = rangePercent(range, range.now);
  const bars = useMemo(() => sparkBars(hours, range), [hours, range]);

  return (
    <>
      <div
        aria-hidden
        className="absolute inset-y-0 left-0 rounded-l-sm bg-white/[0.04]"
        style={{ width: `${nowPct}%` }}
      />
      <div
        aria-hidden
        data-testid="timeline-forecast"
        className="absolute inset-y-0 right-0 rounded-r-sm bg-[repeating-linear-gradient(135deg,rgb(255_255_255/0.13)_0_2px,transparent_2px_7px)]"
        style={{ left: `${nowPct}%` }}
      />
      <svg
        aria-hidden
        data-testid="timeline-sparkline"
        className="absolute inset-0 h-full w-full overflow-visible"
        viewBox={`0 0 ${spanH} 1`}
        preserveAspectRatio="none"
      >
        {bars.map((b) => (
          <rect
            key={b.key}
            x={b.x + 0.1}
            y={1 - b.height}
            width={0.8}
            height={b.height}
            fill={b.forecast ? "rgb(214 228 255 / 0.45)" : "rgb(214 228 255 / 0.85)"}
          />
        ))}
        {days
          .filter((d) => d.boundary)
          .map((d) => (
            <line
              key={d.ms}
              x1={x(d.ms)}
              x2={x(d.ms)}
              y1="0"
              y2="1"
              stroke="rgb(255 255 255 / 0.22)"
              vectorEffect="non-scaling-stroke"
            />
          ))}
        {ticks.map((tick) => (
          <line
            key={tick.ms}
            x1={x(tick.ms)}
            x2={x(tick.ms)}
            y1={tick.localHour % 6 === 0 ? 0.72 : 0.86}
            y2="1"
            stroke={tick.localHour % 6 === 0 ? "rgb(255 255 255 / 0.4)" : "rgb(255 255 255 / 0.18)"}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
    </>
  );
});

function Readout({ timezone, hours }: { timezone: string; hours: readonly WeatherHour[] | null }) {
  const { weather } = useResortScene();
  const range = useTimeline(selectRange);
  const t = useTimeline(selectT);
  const snow = weather.snow;
  const forecast = t > range.now;
  const has = Boolean(snow && hours && hours.length > 0);
  const new24 = has ? snow!.snowfallBetween("summit", t - 24 * HOUR_MS, t) : null;
  const new72 = has ? snow!.snowfallBetween("summit", t - 72 * HOUR_MS, t) : null;
  const temp = hours ? valueNear(hours, t, (h) => h.temperatureC) : null;
  const atNow = Math.abs(t - range.now) < HOUR_MS / 2;

  return (
    <section
      aria-label="Snow as of the timeline"
      className="flex w-[17.5rem] shrink-0 flex-col justify-center gap-1"
    >
      <div className="flex items-center gap-2">
        <time
          dateTime={new Date(t).toISOString()}
          data-testid="timeline-moment"
          className="hud-numeric truncate text-[11px] text-foreground"
        >
          {formatMoment(t, timezone)}
        </time>
        <span
          data-testid="timeline-phase"
          className={cn(
            "rounded-sm px-1 font-mono text-[9px] tracking-widest uppercase",
            atNow
              ? "bg-primary/15 text-primary"
              : forecast
                ? "bg-status-hold/15 text-status-hold"
                : "bg-white/5 text-muted-foreground",
          )}
        >
          {atNow ? "Now" : forecast ? "Forecast" : "Past"}
        </span>
        {atNow ? null : (
          <button
            type="button"
            onClick={() => {
              timelineStore.pause();
              timelineStore.setTime(range.now, "scrub");
            }}
            className="ml-auto rounded-sm px-1 font-mono text-[9px] tracking-widest text-primary uppercase outline-none hover:bg-primary/15 focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            Now
          </button>
        )}
      </div>
      <dl className="flex gap-3" title="Modeled at the summit point">
        <Stat label="24h" testId="timeline-24h">
          {cm(new24)}
        </Stat>
        <Stat label="72h" testId="timeline-72h">
          {cm(new72)}
        </Stat>
        <Stat label="Summit" testId="timeline-temp">
          {celsius(temp)}
        </Stat>
      </dl>
    </section>
  );
}

function Stat({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-1">
      <dt className="font-mono text-[9px] tracking-widest text-muted-foreground uppercase">
        {label}
      </dt>
      <dd data-testid={testId} className="hud-numeric text-xs font-semibold whitespace-nowrap">
        {children}
      </dd>
    </div>
  );
}

const [r, g, b] = SNOW_LOOK.tactical.color;

function Legend() {
  return (
    <figure
      aria-label="Snow shading legend"
      title="Snowfall over the 7 days before the scrubbed moment, modeled at base, mid, and summit and interpolated by elevation. An estimate, not a measured snow depth."
      className="flex w-32 shrink-0 flex-col gap-1"
    >
      <figcaption className="font-mono text-[9px] leading-tight tracking-widest text-muted-foreground uppercase">
        Modeled accumulation
      </figcaption>
      <div
        aria-hidden
        className="h-1.5 rounded-full border border-white/10"
        style={{
          background: `linear-gradient(to right, rgb(${r} ${g} ${b} / 0), rgb(${r} ${g} ${b} / 0.9))`,
        }}
      />
      <p className="hud-numeric flex justify-between text-[9px] leading-tight text-muted-foreground">
        <span>0</span>
        <span className="font-sans">not measured depth</span>
        <span>{SNOW_FULL_CM}+</span>
      </p>
    </figure>
  );
}
