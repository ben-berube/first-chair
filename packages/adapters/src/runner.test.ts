import { describe, expect, it, vi } from "vitest";

import { defineAdapter, type AdapterContext } from "./define.ts";
import { runAdapter, runAdapters } from "./runner.ts";

const ctx: Omit<AdapterContext, "signal"> = {
  now: () => new Date("2026-12-01T17:00:00Z"),
  fetchJson: (async () => ({})) as AdapterContext["fetchJson"],
  fetchHtml: async () => "",
};

const working = (slug: string) =>
  defineAdapter({
    slug,
    fetchStatus: () => ({
      lifts: [{ sourceId: "a", name: "A", status: "open" as const }],
      trails: [],
      snow: { new24h: 1 },
    }),
  });

describe("runAdapter", () => {
  it("returns the validated result with counts and duration", async () => {
    const times = [
      new Date("2026-12-01T17:00:00.000Z"),
      new Date("2026-12-01T17:00:00.000Z"),
      new Date("2026-12-01T17:00:00.300Z"),
    ];
    const outcome = await runAdapter(working("copper-mountain"), {
      ...ctx,
      now: () => times.shift()!,
    });
    expect(outcome).toMatchObject({
      slug: "copper-mountain",
      ok: true,
      error: null,
      durationMs: 300,
      counts: { lifts: 1, trails: 0, snow: 1 },
    });
    expect(outcome.result?.lifts[0]?.resortSlug).toBe("copper-mountain");
  });

  it("turns a throw into an ok: false outcome", async () => {
    const broken = defineAdapter({
      slug: "winter-park",
      fetchStatus: () => {
        throw new Error("selector .lift-row matched nothing");
      },
    });
    await expect(runAdapter(broken, ctx)).resolves.toMatchObject({
      slug: "winter-park",
      ok: false,
      result: null,
      error: "selector .lift-row matched nothing",
      counts: { lifts: 0, trails: 0, snow: 0 },
    });
  });

  it("gives up after the timeout and aborts the adapter's signal", async () => {
    let signal: AbortSignal | undefined;
    const hanging = defineAdapter({
      slug: "steamboat",
      fetchStatus: (c) => {
        signal = c.signal;
        return new Promise(() => {});
      },
    });
    const outcome = await runAdapter(hanging, { ...ctx, timeoutMs: 10 });
    expect(outcome).toMatchObject({ ok: false, error: "steamboat: timed out after 10 ms" });
    expect(signal?.aborted).toBe(true);
  });
});

describe("runAdapters", () => {
  it("runs adapters in parallel and isolates a failure", async () => {
    const order: string[] = [];
    const slow = defineAdapter({
      slug: "eldora",
      fetchStatus: async () => {
        await new Promise((r) => setTimeout(r, 20));
        order.push("eldora");
        return { lifts: [], trails: [] };
      },
    });
    const fast = defineAdapter({
      slug: "arapahoe-basin",
      fetchStatus: async () => {
        order.push("arapahoe-basin");
        throw new Error("boom");
      },
    });
    const outcomes = await runAdapters([slow, fast, working("copper-mountain")], ctx);
    expect(outcomes.map((o) => [o.slug, o.ok])).toEqual([
      ["eldora", true],
      ["arapahoe-basin", false],
      ["copper-mountain", true],
    ]);
    expect(order).toEqual(["arapahoe-basin", "eldora"]);
  });

  it("does not wait on a slow adapter to start the next one", async () => {
    const started = vi.fn();
    const adapters = ["a-one", "a-two", "a-three"].map((slug) =>
      defineAdapter({
        slug,
        fetchStatus: async () => {
          started(slug);
          await new Promise((r) => setTimeout(r, 10));
          return { lifts: [], trails: [] };
        },
      }),
    );
    const run = runAdapters(adapters, ctx);
    await Promise.resolve();
    expect(started).toHaveBeenCalledTimes(3);
    await run;
  });
});
