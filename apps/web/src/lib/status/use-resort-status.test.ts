import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { pollResortStatus, STATUS_POLL_MS, type PageVisibility } from "./use-resort-status";

function fakeVisibility(initial = true) {
  let visible = initial;
  const listeners = new Set<() => void>();
  const visibility: PageVisibility = {
    visible: () => visible,
    subscribe(onChange) {
      listeners.add(onChange);
      return () => listeners.delete(onChange);
    },
  };
  return {
    visibility,
    set(next: boolean) {
      visible = next;
      for (const l of listeners) l();
    },
    listeners,
  };
}

const ok = (slug: string) =>
  new Response(JSON.stringify({ resortSlug: slug, coverage: "live" }), { status: 200 });

describe("pollResortStatus", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("fetches right away and every 60 seconds while visible", async () => {
    const fetcher = vi.fn<(url: string) => Promise<Response>>(async () => ok("copper-mountain"));
    const onResult = vi.fn();
    const page = fakeVisibility();
    const stop = pollResortStatus("copper-mountain", onResult, {
      fetcher: fetcher as unknown as typeof fetch,
      visibility: page.visibility,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]![0]).toBe("/api/resorts/copper-mountain/status");
    expect(onResult).toHaveBeenLastCalledWith({
      ok: true,
      data: { resortSlug: "copper-mountain", coverage: "live" },
    });

    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS - 1);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
    stop();
  });

  it("pauses while hidden and catches up as soon as the page is shown again", async () => {
    const fetcher = vi.fn(async () => ok("copper-mountain"));
    const page = fakeVisibility();
    const stop = pollResortStatus("copper-mountain", () => {}, {
      fetcher: fetcher as unknown as typeof fetch,
      visibility: page.visibility,
    });
    await vi.advanceTimersByTimeAsync(0);
    page.set(false);
    await vi.advanceTimersByTimeAsync(5 * STATUS_POLL_MS);
    expect(fetcher).toHaveBeenCalledTimes(1);
    page.set(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(fetcher).toHaveBeenCalledTimes(2);
    stop();
  });

  it("waits out the rest of the interval when shown again early", async () => {
    const fetcher = vi.fn(async () => ok("copper-mountain"));
    const page = fakeVisibility();
    const stop = pollResortStatus("copper-mountain", () => {}, {
      fetcher: fetcher as unknown as typeof fetch,
      visibility: page.visibility,
    });
    await vi.advanceTimersByTimeAsync(0);
    page.set(false);
    await vi.advanceTimersByTimeAsync(20_000);
    page.set(true);
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS - 20_001);
    expect(fetcher).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetcher).toHaveBeenCalledTimes(2);
    stop();
  });

  it("reports failures and keeps polling", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(new Response("{}", { status: 503 }))
      .mockResolvedValueOnce(ok("copper-mountain"));
    const onResult = vi.fn();
    const stop = pollResortStatus("copper-mountain", onResult, {
      fetcher: fetcher as unknown as typeof fetch,
      visibility: fakeVisibility().visibility,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(onResult).toHaveBeenLastCalledWith(expect.objectContaining({ ok: false }));
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS);
    expect(onResult).toHaveBeenLastCalledWith(expect.objectContaining({ ok: true }));
    stop();
  });

  it("drops an answer that lands after stop, so a resort switch never shows the old resort", async () => {
    let resolve: (r: Response) => void = () => {};
    const fetcher = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((r, reject) => {
          resolve = r;
          init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted")));
        }),
    );
    const onResult = vi.fn();
    const page = fakeVisibility();
    const stop = pollResortStatus("copper-mountain", onResult, {
      fetcher: fetcher as unknown as typeof fetch,
      visibility: page.visibility,
    });
    stop();
    resolve(ok("copper-mountain"));
    await vi.advanceTimersByTimeAsync(STATUS_POLL_MS * 2);
    expect(onResult).not.toHaveBeenCalled();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(page.listeners.size).toBe(0);
  });
});
