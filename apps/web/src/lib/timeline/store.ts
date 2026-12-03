const HOUR_MS = 60 * 60 * 1000;

export const TIMELINE_SPEEDS = [1, 4, 12] as const;
export type TimelineSpeed = (typeof TIMELINE_SPEEDS)[number];

/** Timeline hours per second of playback at 1x: 12x runs the whole 240-hour window in 20 seconds. */
export const HOURS_PER_SECOND = 1;
/** Longest frame gap played through; a backgrounded tab resumes where it left off instead of jumping ahead. */
const MAX_FRAME_MS = 100;

/** Epoch milliseconds. `now` is the moment the timeline treats as the present; later is forecast. */
export type TimelineRange = { from: number; now: number; to: number };

export type TimelineState = {
  t: Date;
  playing: boolean;
  speed: TimelineSpeed;
  range: TimelineRange;
};

/** Why `t` moved, so a listener can tell a user's scrub from playback or a tool call. */
export type TimeCause = "scrub" | "step" | "play" | "url" | "api" | "range";
export type PauseReason = "user" | "end" | "api";

export type TimelineEvents = {
  time: { t: Date; cause: TimeCause };
  play: { from: Date; to: Date; speed: TimelineSpeed };
  pause: { t: Date; reason: PauseReason };
  speed: { speed: TimelineSpeed };
  range: { range: TimelineRange };
};

export type TimelineEvent = keyof TimelineEvents;

export type FrameScheduler = {
  request(callback: (now: number) => void): number;
  cancel(id: number): void;
};

export type PlayOptions = {
  /** Jumps here first. Defaults to the current `t`, or the start of the range when `t` is already at the end. */
  from?: Date | number;
  /** Stops here. Defaults to the end of the range. */
  to?: Date | number;
  speed?: TimelineSpeed;
};

/**
 * The snow timeline's moment, play state, and speed, shared by every layer and panel. React reads it through
 * `useTimeline`; anything else (the map's snow tint, the webcam timelapse, Jarvis's `set_time` and `play_timeline`)
 * can call it and listen to its events directly.
 */
export type TimelineStore = {
  getState(): TimelineState;
  /** Fires on any change; for useSyncExternalStore. */
  subscribe(listener: () => void): () => void;
  on<K extends TimelineEvent>(event: K, handler: (e: TimelineEvents[K]) => void): () => void;
  /** Sets the window and present; `t` is clamped into it. */
  setRange(range: TimelineRange): void;
  setTime(t: Date | number, cause?: TimeCause): void;
  /** Moves by whole hours from the hour nearest `t`. */
  step(hours: number): void;
  play(options?: PlayOptions): void;
  pause(reason?: PauseReason): void;
  toggle(): void;
  setSpeed(speed: TimelineSpeed): void;
};

const toMs = (t: Date | number) => (typeof t === "number" ? t : t.getTime());
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** 168 hours back and 72 forward (inclusive of the current hour), matching the weather API's window. */
export function defaultRange(now: number): TimelineRange {
  const current = Math.floor(now / HOUR_MS) * HOUR_MS;
  return { from: current - 168 * HOUR_MS, now, to: current + 71 * HOUR_MS };
}

const browserFrames: FrameScheduler = {
  request: (callback) => requestAnimationFrame(callback),
  cancel: (id) => cancelAnimationFrame(id),
};

export function createTimelineStore({
  now = Date.now(),
  frames = browserFrames,
}: { now?: number; frames?: FrameScheduler } = {}): TimelineStore {
  let state: TimelineState = {
    t: new Date(now),
    playing: false,
    speed: 4,
    range: defaultRange(now),
  };
  let playTo = state.range.to;
  let frame: number | undefined;
  let lastFrameAt: number | undefined;
  const listeners = new Set<() => void>();
  const handlers: { [K in TimelineEvent]: Set<(e: TimelineEvents[K]) => void> } = {
    time: new Set(),
    play: new Set(),
    pause: new Set(),
    speed: new Set(),
    range: new Set(),
  };

  const emit = <K extends TimelineEvent>(event: K, payload: TimelineEvents[K]) => {
    for (const handler of handlers[event]) handler(payload);
  };
  const commit = (next: Partial<TimelineState>) => {
    state = { ...state, ...next };
    for (const listener of listeners) listener();
  };

  const moveTo = (ms: number, cause: TimeCause) => {
    const { from, to } = state.range;
    const next = clamp(ms, from, to);
    if (next === state.t.getTime()) return;
    const t = new Date(next);
    commit({ t });
    emit("time", { t, cause });
  };

  const stopFrames = () => {
    if (frame !== undefined) frames.cancel(frame);
    frame = undefined;
    lastFrameAt = undefined;
  };

  const pause = (reason: PauseReason = "user") => {
    if (!state.playing) return;
    stopFrames();
    commit({ playing: false });
    emit("pause", { t: state.t, reason });
  };

  const tick = (frameAt: number) => {
    frame = undefined;
    if (!state.playing) return;
    const dt = lastFrameAt === undefined ? 0 : Math.min(MAX_FRAME_MS, frameAt - lastFrameAt);
    lastFrameAt = frameAt;
    const advance = (dt / 1000) * HOURS_PER_SECOND * state.speed * HOUR_MS;
    const end = Math.min(playTo, state.range.to);
    moveTo(Math.min(end, state.t.getTime() + advance), "play");
    if (state.t.getTime() >= end) {
      pause("end");
      return;
    }
    frame = frames.request(tick);
  };

  const play = (options: PlayOptions = {}) => {
    const { range } = state;
    playTo = clamp(options.to === undefined ? range.to : toMs(options.to), range.from, range.to);
    if (options.speed && options.speed !== state.speed) {
      commit({ speed: options.speed });
      emit("speed", { speed: options.speed });
    }
    if (options.from !== undefined) moveTo(toMs(options.from), "api");
    else if (state.t.getTime() >= playTo) moveTo(range.from, "play");
    if (state.t.getTime() >= playTo) return;
    if (!state.playing) commit({ playing: true });
    emit("play", { from: state.t, to: new Date(playTo), speed: state.speed });
    stopFrames();
    frame = frames.request(tick);
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    on(event, handler) {
      handlers[event].add(handler);
      return () => handlers[event].delete(handler);
    },
    setRange(range) {
      const same =
        range.from === state.range.from &&
        range.now === state.range.now &&
        range.to === state.range.to;
      if (same) return;
      commit({ range });
      emit("range", { range });
      playTo = Math.min(playTo, range.to);
      moveTo(state.t.getTime(), "range");
    },
    setTime(t, cause = "api") {
      moveTo(toMs(t), cause);
    },
    step(hours) {
      const hour = Math.round(state.t.getTime() / HOUR_MS) * HOUR_MS;
      moveTo(hour + hours * HOUR_MS, "step");
    },
    play,
    pause,
    toggle() {
      if (state.playing) pause("user");
      else play();
    },
    setSpeed(speed) {
      if (speed === state.speed) return;
      commit({ speed });
      emit("speed", { speed });
    },
  };
}

/** The one timeline for the resort on screen. */
export const timelineStore = createTimelineStore();
