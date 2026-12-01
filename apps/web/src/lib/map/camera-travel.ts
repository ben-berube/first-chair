import type { Map as MapLibreMap, MapLibreEvent, PaddingOptions } from "maplibre-gl";

import { finalReveal, revealAt, wrapLng, type Leg, type Reveal, type TravelPlan } from "./fly-in";

export type TravelOutcome = "arrived" | "interrupted" | "superseded";

export type TravelOptions = {
  /** Cut straight to the end instead of animating. */
  reducedMotion: boolean;
  /** Padding the camera should have on arrival. */
  padding?: PaddingOptions;
};

export type RevealAccess = { get(): Reveal; set(reveal: Reveal): void };

/** Input on the map that takes the camera back from a move. */
const POINTER_EVENTS = ["pointerdown", "wheel", "touchstart"] as const;
/** Escape anywhere, or the keys MapLibre's keyboard handler moves the camera with while the map has focus. */
const CAMERA_KEYS = new Set([
  "Escape",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "+",
  "-",
  "=",
]);
/**
 * A leg still running this long after it should have ended (slow frames, a lost `moveend`) lands on its pose at once,
 * so a move always ends exactly where it was planned to.
 */
const LEG_GRACE_MS = 600;

type LegEvent = MapLibreEvent & { travelLeg?: string };

const cameraOf = ({ pose }: Leg) => ({
  center: pose.center,
  zoom: pose.zoom,
  pitch: pose.pitch,
  bearing: pose.bearing,
});

const POSE_EPSILON = 1e-6;

function atPose(map: MapLibreMap, { pose }: Leg): boolean {
  const { lng, lat } = map.getCenter();
  const near = (a: number, b: number) => Math.abs(a - b) < POSE_EPSILON;
  const bearingGap = ((((map.getBearing() - pose.bearing) % 360) + 540) % 360) - 180;
  return (
    near(wrapLng(lng), wrapLng(pose.center[0])) &&
    near(lat, pose.center[1]) &&
    near(map.getZoom(), pose.zoom) &&
    near(map.getPitch(), pose.pitch) &&
    near(bearingGap, 0)
  );
}

/**
 * Plays a TravelPlan on the map: each leg is one easeTo or flyTo, with the reveal channels (terrain, overlay, globe
 * markers) driven every frame along the leg's tracks. Pointer, wheel, or camera-key input stops the move where it is.
 * Starting a new move supersedes the one in flight.
 */
export class CameraTravel {
  private active: { id: number; finish: (outcome: TravelOutcome) => void } | null = null;
  private seq = 0;
  private fadeFrame = 0;

  constructor(
    private readonly map: MapLibreMap,
    private readonly reveal: RevealAccess,
  ) {}

  get traveling(): boolean {
    return this.active !== null;
  }

  run(plan: TravelPlan, { reducedMotion, padding }: TravelOptions): Promise<TravelOutcome> {
    this.supersede();
    const id = ++this.seq;
    const map = this.map;
    const last = plan.legs.at(-1);
    if (!last) return Promise.resolve("arrived");
    if (reducedMotion) {
      map.jumpTo({ ...cameraOf(last), padding });
      this.reveal.set(finalReveal(plan, this.reveal.get()));
      return Promise.resolve("arrived");
    }

    return new Promise<TravelOutcome>((resolve) => {
      const container = map.getCanvasContainer();
      let interrupted = false;
      let legIndex = -1;
      let legStart = 0;
      let legReveal = this.reveal.get();
      let frame = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;

      const legKey = (i: number) => `${id}:${i}`;
      const lastIndex = plan.legs.length - 1;
      const cameraFor = (i: number, leg: Leg) => ({
        ...cameraOf(leg),
        ...(padding && i === lastIndex ? { padding } : {}),
      });
      const onInput = () => {
        if (interrupted) return;
        interrupted = true;
        map.stop();
      };
      const onKey = (e: KeyboardEvent) => {
        if (!CAMERA_KEYS.has(e.key)) return;
        if (e.key === "Escape" || container.contains(document.activeElement)) onInput();
      };
      const cleanup = () => {
        cancelAnimationFrame(frame);
        clearTimeout(timer);
        for (const type of POINTER_EVENTS) container.removeEventListener(type, onInput);
        window.removeEventListener("keydown", onKey);
        map.off("moveend", onMoveEnd);
      };
      const finish = (outcome: TravelOutcome) => {
        if (this.active?.id !== id) return;
        this.active = null;
        cleanup();
        resolve(outcome);
      };
      const tick = () => {
        const leg = plan.legs[legIndex];
        if (!leg) return;
        this.reveal.set(revealAt(leg, legReveal, performance.now() - legStart));
        frame = requestAnimationFrame(tick);
      };
      const startLeg = (i: number) => {
        const leg = plan.legs[i];
        if (!leg) {
          finish("arrived");
          return;
        }
        legIndex = i;
        legReveal = this.reveal.get();
        legStart = performance.now();
        const camera = cameraFor(i, leg);
        const options = {
          ...camera,
          duration: leg.durationMs,
          // The reduced-motion decision is made above; MapLibre must not shorten the move a second time.
          essential: true,
        };
        const eventData = { travelLeg: legKey(i) };
        if (leg.method === "fly") map.flyTo({ ...options, curve: 1.42 }, eventData);
        else map.easeTo(options, eventData);
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (this.active?.id !== id || i !== legIndex || interrupted) return;
          map.jumpTo(camera, eventData);
          endLeg(i);
        }, leg.durationMs + LEG_GRACE_MS);
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(tick);
      };
      const endLeg = (i: number) => {
        if (this.active?.id !== id || i !== legIndex) return;
        cancelAnimationFrame(frame);
        clearTimeout(timer);
        if (interrupted) {
          finish("interrupted");
          return;
        }
        const leg = plan.legs[i]!;
        this.reveal.set(revealAt(leg, legReveal, leg.durationMs));
        // Terrain switching on under a flight shifts where MapLibre's flyTo ends; the move must still end on the pose.
        if (i === lastIndex && !atPose(map, leg)) map.jumpTo(cameraFor(i, leg));
        // The camera finishes its segment only after moveend listeners return, so the next leg starts after that.
        queueMicrotask(() => {
          if (this.active?.id === id && legIndex === i) startLeg(i + 1);
        });
      };
      function onMoveEnd(e: LegEvent) {
        const i = legIndex;
        if (e.travelLeg === legKey(i)) endLeg(i);
      }

      this.active = { id, finish };
      for (const type of POINTER_EVENTS) {
        container.addEventListener(type, onInput, { passive: true });
      }
      window.addEventListener("keydown", onKey);
      map.on("moveend", onMoveEnd);
      startLeg(0);
    });
  }

  /** Eases the reveal channels to `target` without moving the camera, e.g. after an interrupted move settles. */
  fade(target: Partial<Reveal>, durationMs: number) {
    cancelAnimationFrame(this.fadeFrame);
    const leg: Leg = {
      method: "ease",
      pose: { center: [0, 0], zoom: 0, pitch: 0, bearing: 0 },
      durationMs,
      reveal: Object.fromEntries(
        Object.entries(target).map(([k, to]) => [k, { to, startMs: 0, endMs: durationMs }]),
      ),
    };
    const start = this.reveal.get();
    const began = performance.now();
    const step = () => {
      const elapsed = performance.now() - began;
      this.reveal.set(revealAt(leg, start, elapsed));
      if (elapsed < durationMs) this.fadeFrame = requestAnimationFrame(step);
    };
    step();
  }

  /** Ends the move in flight, if any, leaving the camera where it is. */
  supersede() {
    cancelAnimationFrame(this.fadeFrame);
    const active = this.active;
    if (!active) return;
    active.finish("superseded");
    this.map.stop();
  }

  destroy() {
    this.supersede();
  }
}
