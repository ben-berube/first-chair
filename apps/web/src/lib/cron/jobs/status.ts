import {
  ADAPTERS,
  errorMessage,
  http as defaultHttp,
  isDue,
  runAdapter,
  type AdapterCounts,
  type HttpClient,
  type ResortAdapter,
} from "@firstchair/adapters";
import {
  insertStatusSnapshots,
  latestRunPerAdapter,
  recordAdapterRun,
  type Database,
  type NewAdapterRun,
} from "@firstchair/db";
import type { StatusMatches } from "@firstchair/geo";
import { getResort } from "@firstchair/resorts";

import { featureIndexSource, matchResult, type FeatureIndexSource } from "@/lib/status/features";
import { toSnapshotRows } from "@/lib/status/snapshots";
import type { CronJob } from "../types";

export type StatusJobOptions = {
  /** Defaults to every registered adapter. */
  adapters?: readonly ResortAdapter[];
  http?: Pick<HttpClient, "fetchJson" | "fetchHtml">;
  now?: () => Date;
  timeoutMs?: number;
  /** OpenSkiData features to match names against, made once per run. Defaults to the published geo build. */
  features?: () => FeatureIndexSource;
};

type AdapterRunOutcome = NewAdapterRun & { counts: AdapterCounts };

async function persistRun(db: Database | null, run: AdapterRunOutcome): Promise<void> {
  let runId: number | null = null;
  if (db) {
    try {
      runId = (await recordAdapterRun(db, run)).id;
    } catch (err) {
      console.error(`[cron:${run.job}] adapter_run write failed for ${run.adapter}`, err);
    }
  }
  console.log(JSON.stringify({ event: "adapter_run", ...run, runId, persisted: runId !== null }));
}

/**
 * Runs every due adapter in parallel. Each one is isolated: a throw, bad data, a timeout, or a
 * failed snapshot write becomes that adapter's own failed `adapter_run` row and never fails the
 * batch. Due-ness comes from each adapter's last attempt in `adapter_run` and its resort's local
 * time, so the cron route can tick more often than any single resort is polled. Before a snapshot
 * write, lift and trail names are matched to OpenSkiData features; a missing geo build or a match
 * error only leaves the feature columns null.
 */
export function createStatusJob(options: StatusJobOptions = {}): CronJob {
  return async ({ db, job, startedAt }) => {
    const adapters = options.adapters ?? ADAPTERS;
    const http = options.http ?? defaultHttp;
    const now = options.now ?? (() => new Date());
    let features: FeatureIndexSource | undefined;

    const lastRuns = new Map(
      db ? (await latestRunPerAdapter(db, job)).map((run) => [run.adapter, run.startedAt]) : [],
    );
    const due = adapters.filter((adapter) => {
      const resort = getResort(adapter.slug);
      // Unknown slugs still run so the failure below lands in adapter_run.
      if (!resort) return true;
      return isDue({
        timezone: resort.timezone,
        now: startedAt,
        lastRunAt: lastRuns.get(adapter.slug) ?? null,
      });
    });

    const runs = await Promise.all(
      due.map(async (adapter): Promise<AdapterRunOutcome> => {
        const resort = getResort(adapter.slug);
        if (!resort) {
          const at = now();
          return {
            job,
            adapter: adapter.slug,
            startedAt: at,
            finishedAt: at,
            durationMs: 0,
            ok: false,
            error: `${adapter.slug} is not in the resort registry`,
            counts: { lifts: 0, trails: 0, snow: 0 },
          };
        }

        const outcome = await runAdapter(adapter, {
          now,
          fetchJson: http.fetchJson,
          fetchHtml: http.fetchHtml,
          timeoutMs: options.timeoutMs,
        });
        let { ok, error } = outcome;
        if (outcome.ok && db) {
          let matches: StatusMatches | null = null;
          try {
            features ??= (options.features ?? featureIndexSource)();
            matches = await matchResult(adapter.slug, outcome.result, features);
          } catch (err) {
            console.error(`[cron:${job}] feature match failed for ${adapter.slug}`, err);
          }
          try {
            await insertStatusSnapshots(
              db,
              toSnapshotRows(outcome.result, {
                fetchedAt: outcome.finishedAt,
                timezone: resort.timezone,
                matches,
              }),
            );
          } catch (err) {
            ok = false;
            error = `snapshot write failed: ${errorMessage(err)}`;
            console.error(`[cron:${job}] ${error}`, err);
          }
        }
        const finishedAt = now();
        return {
          job,
          adapter: adapter.slug,
          startedAt: outcome.startedAt,
          finishedAt,
          durationMs: finishedAt.getTime() - outcome.startedAt.getTime(),
          ok,
          error,
          counts: outcome.counts,
        };
      }),
    );

    await Promise.all(runs.map((run) => persistRun(db, run)));

    const succeeded = runs.filter((run) => run.ok);
    const sum = (key: keyof AdapterCounts) =>
      succeeded.reduce((total, run) => total + run.counts[key], 0);
    return {
      counts: {
        adapters: adapters.length,
        due: due.length,
        ok: succeeded.length,
        failed: runs.length - succeeded.length,
        lifts: sum("lifts"),
        trails: sum("trails"),
        snow: sum("snow"),
      },
    };
  };
}

/** Lift, trail, and snow report status from every registered resort adapter. */
export const status = createStatusJob();
