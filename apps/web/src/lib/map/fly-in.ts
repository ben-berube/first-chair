import type { CameraPose } from "./pose";

/** Over the Rockies, where most Ikon resorts (Copper included) are. */
export const GLOBE_CENTER: readonly [number, number] = [-100, 36];

/** The whole move, both legs, stays under the 3.5 s the fly-in is allowed. */
export const TRAVEL_BUDGET_MS = 3400;
/** Terrain rises, then runs and lifts fade in, over the last second of the dive. */
export const REVEAL_MS = 1000;
export const OVERLAY_REVEAL_MS = 400;
/** How far the camera pulls back past the resting globe before it dives. */
export const ORBIT_PULLBACK = 0.35;
/** Below this zoom the camera counts as looking at the globe rather than at a mountain. */
export const GLOBE_MAX_ZOOM = 6;
/** Interrupting a fly-in this close to the target zoom lands on the resort instead of cancelling. */
export const COMMIT_WITHIN_ZOOM = 3;

export type Viewport = { width: number; height: number };

export type RevealChannel = "terrain" | "overlay" | "markers";
/** 0..1 per channel: terrain exaggeration as a fraction of the user's, overlay and globe marker opacity. */
export type Reveal = Record<RevealChannel, number>;

export const GLOBE_REVEAL: Reveal = { terrain: 0, overlay: 0, markers: 1 };
export const RESORT_REVEAL: Reveal = { terrain: 1, overlay: 1, markers: 0 };

/**
 * A channel moving to `to` between `startMs` and `endMs` of its leg, from `from` when given, otherwise from wherever
 * it was when the leg began.
 */
export type RevealTrack = { from?: number; to: number; startMs: number; endMs: number };

export type Leg = {
  method: "ease" | "fly";
  pose: CameraPose;
  durationMs: number;
  reveal: Partial<Record<RevealChannel, RevealTrack>>;
};

export type TravelPlan = { legs: Leg[] };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Longitude in [-180, 180). */
export function wrapLng(lng: number): number {
  const w = (((lng + 180) % 360) + 360) % 360;
  return w - 180;
}

/** Central angle between two points on the sphere, in degrees. */
export function arcDegrees(a: readonly [number, number], b: readonly [number, number]): number {
  const [lng1, lat1] = [rad(a[0]), rad(a[1])];
  const [lng2, lat2] = [rad(b[0]), rad(b[1])];
  const h =
    Math.sin((lat2 - lat1) / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin((lng2 - lng1) / 2) ** 2;
  return (2 * Math.asin(Math.min(1, Math.sqrt(h))) * 180) / Math.PI;
}

const EARTH_KM_PER_DEG = 111.195;

/**
 * Zoom at which the globe fills most of the shorter side of the view. MapLibre scales the globe so its center matches
 * Mercator there, which makes it larger away from the equator by 1 / cos(latitude).
 */
export function globeZoom(viewport: Viewport, lat = GLOBE_CENTER[1]): number {
  const side = Math.max(1, Math.min(viewport.width, viewport.height));
  const zoom = Math.log2((0.86 * side * Math.PI * Math.cos(rad(lat))) / 512);
  return Math.round(clamp(zoom, 0.5, 3) * 100) / 100;
}

/** The resting globe, centered on `center` (Copper's side of the planet by default). */
export function globePose(
  viewport: Viewport,
  center: readonly [number, number] = GLOBE_CENTER,
): CameraPose {
  const lat = clamp(center[1], -60, 60);
  return {
    center: [wrapLng(center[0]), lat],
    zoom: globeZoom(viewport, lat),
    pitch: 0,
    bearing: 0,
  };
}

/** Time to swing the globe round by `degrees`: a quick nudge for a neighbor, a full second for the far side. */
function spinMs(degrees: number): number {
  return Math.round(clamp(350 + degrees * 4, 400, 1000));
}

/**
 * From the globe: ease out to a high orbit over the resort, then fly down onto its pose. Terrain rises over the last
 * second of the dive and the runs and lifts fade in over its last 400 ms, while the globe's markers fade out early.
 *
 * Between two mountains (the camera already below GLOBE_MAX_ZOOM): one flyTo, whose own arc climbs and descends.
 */
export function planFlyIn(from: CameraPose, to: CameraPose, viewport: Viewport): TravelPlan {
  const arrive: Leg["reveal"] = {
    terrain: { to: 1, startMs: -REVEAL_MS, endMs: -OVERLAY_REVEAL_MS },
    overlay: { to: 1, startMs: -OVERLAY_REVEAL_MS, endMs: 0 },
  };
  if (from.zoom > GLOBE_MAX_ZOOM) {
    const km = arcDegrees(from.center, to.center) * EARTH_KM_PER_DEG;
    const durationMs = Math.round(
      clamp(1400 + 380 * Math.log2(1 + km / 10), 1400, TRAVEL_BUDGET_MS),
    );
    const reveal = anchor(arrive, durationMs);
    return {
      legs: [
        {
          method: "fly",
          pose: to,
          durationMs,
          // The previous resort's runs are gone the moment the move starts; the new ones fade in on arrival.
          reveal: {
            ...reveal,
            overlay: { ...reveal.overlay!, from: 0 },
            markers: { to: 0, startMs: 0, endMs: 0 },
          },
        },
      ],
    };
  }
  const orbitMs = spinMs(arcDegrees(from.center, to.center));
  const diveMs = Math.min(2800, TRAVEL_BUDGET_MS - orbitMs);
  const orbit: CameraPose = {
    center: to.center,
    zoom: Math.max(0, Math.min(from.zoom, globeZoom(viewport, to.center[1])) - ORBIT_PULLBACK),
    pitch: 0,
    bearing: 0,
  };
  return {
    legs: [
      {
        method: "ease",
        pose: orbit,
        durationMs: orbitMs,
        reveal: { overlay: { to: 0, startMs: 0, endMs: 0 } },
      },
      {
        method: "fly",
        pose: to,
        durationMs: diveMs,
        reveal: { ...anchor(arrive, diveMs), markers: { to: 0, startMs: 0, endMs: 500 } },
      },
    ],
  };
}

/**
 * Back to the globe, the fly-in in reverse: rise straight up off the mountain as the terrain settles flat and the
 * runs fade, then swing round to the globe the camera left from.
 */
export function planFlyOut(from: CameraPose, globe: CameraPose): TravelPlan {
  const settleMs = spinMs(arcDegrees(from.center, globe.center));
  const riseMs = Math.min(2400, TRAVEL_BUDGET_MS - settleMs);
  const orbit: CameraPose = {
    center: from.center,
    zoom: Math.max(0, globe.zoom - ORBIT_PULLBACK),
    pitch: 0,
    bearing: 0,
  };
  return {
    legs: [
      {
        method: "ease",
        pose: orbit,
        durationMs: riseMs,
        reveal: {
          overlay: { to: 0, startMs: 0, endMs: OVERLAY_REVEAL_MS },
          terrain: { to: 0, startMs: OVERLAY_REVEAL_MS, endMs: REVEAL_MS },
          markers: { to: 1, startMs: riseMs - 500, endMs: riseMs },
        },
      },
      { method: "ease", pose: globe, durationMs: settleMs, reveal: {} },
    ],
  };
}

const tracks = (reveal: Leg["reveal"]) => Object.entries(reveal) as [RevealChannel, RevealTrack][];

/** Track times of zero or less count back from the end of a leg of `durationMs`. */
function anchor(reveal: Leg["reveal"], durationMs: number): Leg["reveal"] {
  const fromEnd = (ms: number) => Math.max(0, durationMs + ms);
  const out: Leg["reveal"] = {};
  for (const [channel, track] of tracks(reveal)) {
    out[channel] = { ...track, startMs: fromEnd(track.startMs), endMs: fromEnd(track.endMs) };
  }
  return out;
}

export function planDurationMs(plan: TravelPlan): number {
  return plan.legs.reduce((sum, leg) => sum + leg.durationMs, 0);
}

const smoothstep = (t: number) => t * t * (3 - 2 * t);

/** A channel's value `elapsedMs` into its leg, given its value when the leg began. */
export function trackValue(track: RevealTrack, legStart: number, elapsedMs: number): number {
  const from = track.from ?? legStart;
  const span = track.endMs - track.startMs;
  const t =
    span <= 0
      ? elapsedMs >= track.startMs
        ? 1
        : 0
      : clamp((elapsedMs - track.startMs) / span, 0, 1);
  return from + (track.to - from) * smoothstep(t);
}

/** Every channel at `elapsedMs` into a leg that began with `start`. */
export function revealAt(leg: Leg, start: Reveal, elapsedMs: number): Reveal {
  const out = { ...start };
  for (const [channel, track] of tracks(leg.reveal)) {
    out[channel] = trackValue(track, start[channel], elapsedMs);
  }
  return out;
}

/** Every channel once the whole plan has played: what a reduced-motion cut jumps straight to. */
export function finalReveal(plan: TravelPlan, start: Reveal): Reveal {
  return plan.legs.reduce((reveal, leg) => revealAt(leg, reveal, leg.durationMs), start);
}

/**
 * What an interrupted move settles into. Going back to the globe, or following a URL change, always lands; a fly-in
 * the user cuts short far from the mountain stays on the globe where they grabbed it.
 */
export function interruptedOutcome({
  toGlobe,
  followsUrl,
  zoom,
  targetZoom,
}: {
  toGlobe: boolean;
  followsUrl: boolean;
  zoom: number;
  targetZoom: number;
}): "land" | "cancel" {
  if (toGlobe || followsUrl) return "land";
  return zoom >= targetZoom - COMMIT_WITHIN_ZOOM ? "land" : "cancel";
}
