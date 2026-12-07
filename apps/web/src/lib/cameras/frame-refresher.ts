/** A decoded frame that holds memory until it is closed, like an ImageBitmap. */
export type Closable = { close(): void };

export type RefreshTarget = {
  id: string;
  /** The frame's URL at a moment, so each refresh can ask past the browser's and the CDN's caches. */
  url: (nowMs: number) => string;
  intervalMs: number;
};

/** The last frame drawn for a camera: when it was taken (null before the first), and whether the latest try failed. */
export type FrameState = { at: number | null; failed: boolean };

export type FrameRefresherDeps<F extends Closable> = {
  fetch: (url: string, init: { signal: AbortSignal }) => Promise<Response>;
  decode: (blob: Blob) => Promise<F>;
  /** Copies the frame where it is shown. The frame is closed as soon as this returns. */
  draw: (id: string, frame: F) => void;
  /** After every try, drawn or failed. */
  onChange: (id: string, state: FrameState) => void;
  now?: () => number;
};

/** The header the frame proxy reports the upstream capture time in. */
export const FRAME_TIME_HEADER = "x-frame-time";

function frameTime(res: Response, fallback: number): number {
  const at = Date.parse(res.headers.get(FRAME_TIME_HEADER) ?? "");
  return Number.isFinite(at) ? at : fallback;
}

/**
 * Keeps each camera's latest frame drawn, one request per camera at a time, each starting a full interval after the
 * last one finished. A frame is decoded off the page before it is drawn, so the old one stays on screen until the new
 * one replaces it in one step, and is closed right after. A failed refresh keeps the last frame. Nothing is retained
 * per refresh: memory is the drawing surface plus at most one frame in flight per camera.
 */
export class FrameRefresher<F extends Closable> {
  private readonly targets = new Map<string, RefreshTarget>();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly inFlight = new Map<string, AbortController>();
  private readonly states = new Map<string, FrameState>();
  private readonly now: () => number;
  private stopped = false;

  constructor(private readonly deps: FrameRefresherDeps<F>) {
    this.now = deps.now ?? Date.now;
  }

  /** Starts refreshing new targets and stops the ones left out. A target whose interval changed restarts. */
  setTargets(next: readonly RefreshTarget[]) {
    const keep = new Map(next.map((t) => [t.id, t]));
    for (const [id, current] of this.targets) {
      const wanted = keep.get(id);
      if (!wanted || wanted.intervalMs !== current.intervalMs) this.cancel(id);
    }
    for (const target of next) {
      if (this.targets.has(target.id)) {
        this.targets.set(target.id, target);
        continue;
      }
      this.targets.set(target.id, target);
      void this.load(target.id);
    }
  }

  state(id: string): FrameState | undefined {
    return this.states.get(id);
  }

  /** Requests and timers currently held, for checking nothing piles up. */
  pending(): { requests: number; timers: number } {
    return { requests: this.inFlight.size, timers: this.timers.size };
  }

  stop() {
    this.stopped = true;
    for (const id of [...this.targets.keys()]) this.cancel(id);
  }

  /** Aborting the request is what tells its `load` the camera was dropped, even if it is added back right away. */
  private cancel(id: string) {
    this.targets.delete(id);
    this.states.delete(id);
    clearTimeout(this.timers.get(id));
    this.timers.delete(id);
    this.inFlight.get(id)?.abort();
    this.inFlight.delete(id);
  }

  private schedule(id: string) {
    const target = this.targets.get(id);
    if (!target || this.stopped) return;
    clearTimeout(this.timers.get(id));
    this.timers.set(
      id,
      setTimeout(() => {
        this.timers.delete(id);
        void this.load(id);
      }, target.intervalMs),
    );
  }

  private async load(id: string) {
    const target = this.targets.get(id);
    if (!target || this.stopped || this.inFlight.has(id)) return;
    const controller = new AbortController();
    this.inFlight.set(id, controller);
    const live = () => !controller.signal.aborted && this.targets.has(id);
    try {
      const startedAt = this.now();
      const res = await this.deps.fetch(target.url(startedAt), { signal: controller.signal });
      if (!res.ok) throw new Error(`frame ${res.status}`);
      const at = frameTime(res, startedAt);
      const frame = await this.deps.decode(await res.blob());
      try {
        if (live()) this.deps.draw(id, frame);
      } finally {
        frame.close();
      }
      if (!live()) return;
      this.update(id, { at, failed: false });
    } catch {
      if (!live()) return;
      this.update(id, { at: this.states.get(id)?.at ?? null, failed: true });
    } finally {
      if (this.inFlight.get(id) === controller) this.inFlight.delete(id);
      if (live()) this.schedule(id);
    }
  }

  private update(id: string, state: FrameState) {
    this.states.set(id, state);
    this.deps.onChange(id, state);
  }
}
