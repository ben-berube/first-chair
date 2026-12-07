import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FRAME_TIME_HEADER, FrameRefresher, type RefreshTarget } from "./frame-refresher";

const MINUTE = 60_000;

type Frame = { id: number; closed: boolean; close(): void };

/** A refresher over fake fetch and decode that counts every frame it makes, draws, and closes. */
function harness({
  latencyMs = 200,
  fail = () => false,
}: { latencyMs?: number; fail?: (call: number) => boolean } = {}) {
  const frames: Frame[] = [];
  const drawn: { id: string; frame: number }[] = [];
  const requested: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  let calls = 0;
  const refresher = new FrameRefresher<Frame>({
    fetch: (url, { signal }) => {
      requested.push(url);
      const call = calls++;
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      return new Promise((resolve, reject) => {
        const done = () => {
          inFlight--;
          signal.removeEventListener("abort", abort);
        };
        const abort = () => {
          clearTimeout(timer);
          done();
          reject(new DOMException("aborted", "AbortError"));
        };
        signal.addEventListener("abort", abort);
        const timer = setTimeout(() => {
          done();
          resolve(
            fail(call)
              ? new Response(null, { status: 502 })
              : new Response(new Blob([new Uint8Array([0xff, 0xd8])]), {
                  headers: { [FRAME_TIME_HEADER]: new Date(Date.now() - 5_000).toISOString() },
                }),
          );
        }, latencyMs);
      });
    },
    decode: async () => {
      const frame: Frame = {
        id: frames.length,
        closed: false,
        close() {
          this.closed = true;
        },
      };
      frames.push(frame);
      return frame;
    },
    draw: (id, frame) => drawn.push({ id, frame: frame.id }),
    onChange: () => {},
  });
  return {
    refresher,
    frames,
    drawn,
    requested,
    maxInFlight: () => maxInFlight,
  };
}

const target = (id: string, intervalMs = MINUTE): RefreshTarget => ({
  id,
  url: (now) => `/frame/${id}?t=${Math.floor(now / intervalMs)}`,
  intervalMs,
});

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2026-12-01T17:00:00Z") });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("FrameRefresher", () => {
  it("over 30 minutes keeps one request per camera, closes every frame, and holds nothing more", async () => {
    const h = harness();
    h.refresher.setTargets([target("union"), target("excelerator"), target("stake", 2 * MINUTE)]);
    for (let minute = 0; minute < 30; minute++) {
      await vi.advanceTimersByTimeAsync(MINUTE);
      const { requests, timers } = h.refresher.pending();
      expect(requests + timers).toBeLessThanOrEqual(3);
      expect(h.frames.filter((f) => !f.closed)).toHaveLength(0);
    }
    expect(h.maxInFlight()).toBeLessThanOrEqual(3);
    const per = (id: string) => h.drawn.filter((d) => d.id === id).length;
    // A refresh starts a full interval after the last one finished, so latency stretches the cadence a little.
    expect(per("union")).toBeGreaterThanOrEqual(29);
    expect(per("union")).toBeLessThanOrEqual(31);
    expect(per("stake")).toBeGreaterThanOrEqual(14);
    expect(per("stake")).toBeLessThanOrEqual(16);
    expect(h.frames).toHaveLength(h.drawn.length);
    expect(h.refresher.state("union")).toEqual({ at: expect.any(Number), failed: false });
  });

  it("never overlaps requests for one camera, even when the host is slower than the interval", async () => {
    const h = harness({ latencyMs: 90_000 });
    h.refresher.setTargets([target("union")]);
    await vi.advanceTimersByTimeAsync(30 * MINUTE);
    expect(h.maxInFlight()).toBe(1);
    expect(h.drawn.length).toBe(Math.floor((30 * MINUTE) / (MINUTE + 90_000)));
  });

  it("keeps the last frame and its time when a refresh fails, and tries again next interval", async () => {
    const h = harness({ fail: (call) => call === 1 });
    h.refresher.setTargets([target("union")]);
    await vi.advanceTimersByTimeAsync(1_000);
    const first = h.refresher.state("union");
    expect(first).toMatchObject({ failed: false });
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(h.refresher.state("union")).toEqual({ at: first!.at, failed: true });
    expect(h.drawn).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(h.refresher.state("union")).toMatchObject({ failed: false });
    expect(h.drawn).toHaveLength(2);
  });

  it("keeps refreshing when the same cameras are passed again as new objects", async () => {
    const h = harness({ latencyMs: 5_000 });
    h.refresher.setTargets([target("union")]);
    await vi.advanceTimersByTimeAsync(1_000);
    h.refresher.setTargets([target("union")]);
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(h.drawn.length).toBeGreaterThanOrEqual(9);
  });

  it("closes a frame that lands after its camera was dropped, without drawing it", async () => {
    let release: (() => void) | undefined;
    const closed: number[] = [];
    const drawn: string[] = [];
    const refresher = new FrameRefresher<{ close(): void }>({
      fetch: async () => new Response(new Blob([new Uint8Array([1])])),
      decode: () =>
        new Promise((resolve) => {
          release = () => resolve({ close: () => closed.push(1) });
        }),
      draw: (id) => drawn.push(id),
      onChange: () => {},
    });
    refresher.setTargets([target("union")]);
    await vi.advanceTimersByTimeAsync(10);
    refresher.setTargets([]);
    release?.();
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    expect(drawn).toEqual([]);
    expect(closed).toEqual([1]);
    expect(refresher.pending()).toEqual({ requests: 0, timers: 0 });
  });

  it("stops every request and timer", async () => {
    const h = harness();
    h.refresher.setTargets([target("union"), target("excelerator")]);
    await vi.advanceTimersByTimeAsync(100);
    h.refresher.stop();
    expect(h.refresher.pending()).toEqual({ requests: 0, timers: 0 });
    const before = h.requested.length;
    await vi.advanceTimersByTimeAsync(30 * MINUTE);
    expect(h.requested.length).toBe(before);
    expect(h.drawn).toHaveLength(0);
  });

  it("asks past the caches with a URL that changes once per interval", async () => {
    const h = harness();
    h.refresher.setTargets([target("union")]);
    await vi.advanceTimersByTimeAsync(3 * MINUTE + 1_000);
    expect(new Set(h.requested).size).toBe(h.requested.length);
  });
});
