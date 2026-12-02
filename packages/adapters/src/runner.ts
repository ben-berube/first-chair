import type { AdapterContext, ResortAdapter } from "./define.ts";
import type { StatusResult } from "./schema.ts";

/** Upper bound for one adapter, across its fetches, retry, and parsing. */
export const ADAPTER_TIMEOUT_MS = 25_000;

export type AdapterCounts = { lifts: number; trails: number; snow: number };

type OutcomeBase = { slug: string; startedAt: Date; finishedAt: Date; durationMs: number };

export type AdapterOutcome =
  | (OutcomeBase & { ok: true; result: StatusResult; error: null; counts: AdapterCounts })
  | (OutcomeBase & { ok: false; result: null; error: string; counts: AdapterCounts });

export type RunAdapterOptions = Omit<AdapterContext, "signal"> & { timeoutMs?: number };

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function countStatus(result: StatusResult | null): AdapterCounts {
  return {
    lifts: result?.lifts.length ?? 0,
    trails: result?.trails.length ?? 0,
    snow: result?.snow ? 1 : 0,
  };
}

/**
 * Runs one adapter and never rejects: a throw, a validation failure, or a timeout comes back as an
 * `ok: false` outcome with the error text, so one broken resort can't take down a batch.
 */
export async function runAdapter(
  adapter: ResortAdapter,
  options: RunAdapterOptions,
): Promise<AdapterOutcome> {
  const { timeoutMs = ADAPTER_TIMEOUT_MS, ...ctx } = options;
  const startedAt = ctx.now();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`${adapter.slug}: timed out after ${timeoutMs} ms`));
    }, timeoutMs);
  });

  try {
    const result = await Promise.race([
      adapter.fetchStatus({ ...ctx, signal: controller.signal }),
      timeout,
    ]);
    const finishedAt = ctx.now();
    return {
      slug: adapter.slug,
      ok: true,
      startedAt,
      finishedAt,
      durationMs: finishedAt.getTime() - startedAt.getTime(),
      result,
      error: null,
      counts: countStatus(result),
    };
  } catch (err) {
    const finishedAt = ctx.now();
    return {
      slug: adapter.slug,
      ok: false,
      startedAt,
      finishedAt,
      durationMs: finishedAt.getTime() - startedAt.getTime(),
      result: null,
      error: errorMessage(err),
      counts: countStatus(null),
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Runs adapters concurrently, each isolated by `runAdapter`. Outcomes keep the input order. */
export function runAdapters(
  adapters: readonly ResortAdapter[],
  options: RunAdapterOptions,
): Promise<AdapterOutcome[]> {
  return Promise.all(adapters.map((adapter) => runAdapter(adapter, options)));
}
