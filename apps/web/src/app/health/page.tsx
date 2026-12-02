import type { Metadata } from "next";

import { getHealth, type HealthReport } from "@/lib/health";
import { cn } from "@/lib/utils";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Health" };

function StatusDot({ ok }: { ok: boolean }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-2 rounded-full", ok ? "bg-emerald-400" : "bg-red-500")}
    />
  );
}

const utc = (iso: string | null) => (iso ? iso.replace("T", " ").slice(0, 19) : "never");

function databaseSummary(database: HealthReport["database"]): string {
  switch (database.status) {
    case "connected":
      return `Connected (${database.latencyMs} ms)`;
    case "not_configured":
      return "Not configured. Cron runs are logged to the function logs instead of stored.";
    case "unreachable":
      return `Unreachable: ${database.error}`;
    default: {
      const unhandled: never = database.status;
      return unhandled;
    }
  }
}

export default async function HealthPage() {
  const report = await getHealth();
  const { version, cron, database, jobs, adapters } = report;

  return (
    <main className="mx-auto flex min-h-dvh max-w-4xl flex-col gap-8 px-6 py-12 font-mono text-sm">
      <header className="flex items-baseline justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">System health</h1>
        <p className="text-muted-foreground">
          Checked <time dateTime={report.checkedAt}>{report.checkedAt}</time>
        </p>
      </header>

      <section aria-labelledby="version-heading" className="rounded-lg border border-border p-4">
        <h2
          id="version-heading"
          className="mb-2 text-xs uppercase tracking-widest text-muted-foreground"
        >
          Version
        </h2>
        <p data-testid="version">
          v{version.app}
          {version.commit ? ` (${version.commit})` : ""} · {version.environment}
        </p>
      </section>

      <section aria-labelledby="cron-heading" className="rounded-lg border border-border p-4">
        <h2
          id="cron-heading"
          className="mb-2 text-xs uppercase tracking-widest text-muted-foreground"
        >
          Cron
        </h2>
        <p className="flex items-center gap-2" data-testid="cron-status">
          <StatusDot ok={cron.reachable} />
          {cron.reachable
            ? `Reachable at ${cron.endpoint}`
            : "Unreachable: CRON_SECRET is not set, so scheduled requests are refused"}
        </p>
        <p className="mt-1 text-muted-foreground">
          Jobs: {cron.jobs.join(", ")} · results go to{" "}
          {cron.persistence === "database" ? "adapter_run" : "function logs"}
        </p>
      </section>

      <section aria-labelledby="db-heading" className="rounded-lg border border-border p-4">
        <h2
          id="db-heading"
          className="mb-2 text-xs uppercase tracking-widest text-muted-foreground"
        >
          Database
        </h2>
        <p
          className="flex items-center gap-2"
          data-testid="db-status"
          data-status={database.status}
        >
          <StatusDot ok={database.status !== "unreachable"} />
          {databaseSummary(database)}
        </p>
      </section>

      <section aria-labelledby="jobs-heading" className="rounded-lg border border-border p-4">
        <h2
          id="jobs-heading"
          className="mb-3 text-xs uppercase tracking-widest text-muted-foreground"
        >
          Latest run per job
        </h2>
        {!database.configured ? (
          <p className="text-muted-foreground">Run history needs a database.</p>
        ) : jobs.length === 0 ? (
          <p className="text-muted-foreground">No runs recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="text-muted-foreground">
                <tr>
                  <th className="py-1 pr-4 font-normal">Job</th>
                  <th className="py-1 pr-4 font-normal">Result</th>
                  <th className="py-1 pr-4 font-normal">Started (UTC)</th>
                  <th className="py-1 pr-4 font-normal">Duration</th>
                  <th className="py-1 font-normal">Counts</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((run) => (
                  <tr key={run.job} className="border-t border-border" data-job={run.job}>
                    <td className="py-2 pr-4">{run.job}</td>
                    <td className="py-2 pr-4">
                      <span className="flex items-center gap-2">
                        <StatusDot ok={run.ok} />
                        {run.ok ? "ok" : `error: ${run.error}`}
                      </span>
                    </td>
                    <td className="py-2 pr-4">
                      <time dateTime={run.startedAt}>
                        {run.startedAt.replace("T", " ").slice(0, 19)}
                      </time>
                    </td>
                    <td className="py-2 pr-4">{run.durationMs} ms</td>
                    <td className="py-2 text-muted-foreground">
                      {Object.keys(run.counts).length ? JSON.stringify(run.counts) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="adapters-heading" className="rounded-lg border border-border p-4">
        <h2
          id="adapters-heading"
          className="mb-3 text-xs uppercase tracking-widest text-muted-foreground"
        >
          Status adapters
        </h2>
        {adapters.length === 0 ? (
          <p className="text-muted-foreground">
            No resort adapters registered yet. Every resort reports coverage &quot;none&quot;.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="text-muted-foreground">
                <tr>
                  <th className="py-1 pr-4 font-normal">Adapter</th>
                  <th className="py-1 pr-4 font-normal">Last success (UTC)</th>
                  <th className="py-1 pr-4 font-normal">Last run (UTC)</th>
                  <th className="py-1 pr-4 font-normal">Result</th>
                  <th className="py-1 font-normal">Counts</th>
                </tr>
              </thead>
              <tbody>
                {adapters.map((adapter) => (
                  <tr
                    key={adapter.slug}
                    className="border-t border-border align-top"
                    data-adapter={adapter.slug}
                  >
                    <td className="whitespace-nowrap py-2 pr-4">
                      {adapter.slug}
                      {adapter.resort ? (
                        <span className="block text-muted-foreground">{adapter.resort}</span>
                      ) : null}
                      {adapter.registered ? null : (
                        <span className="block text-muted-foreground">no longer registered</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap py-2 pr-4">
                      <time dateTime={adapter.lastSuccessAt ?? undefined}>
                        {utc(adapter.lastSuccessAt)}
                      </time>
                    </td>
                    <td className="whitespace-nowrap py-2 pr-4">
                      <time dateTime={adapter.lastRunAt ?? undefined}>
                        {utc(adapter.lastRunAt)}
                      </time>
                    </td>
                    <td className="min-w-72 py-2 pr-4">
                      {adapter.ok === null ? (
                        <span className="text-muted-foreground">
                          {database.configured ? "not run yet" : "needs a database"}
                        </span>
                      ) : (
                        <span className="flex items-start gap-2">
                          <span className="mt-1.5">
                            <StatusDot ok={adapter.ok} />
                          </span>
                          <span className="whitespace-pre-wrap break-words">
                            {adapter.ok ? "ok" : `error: ${adapter.error}`}
                          </span>
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap py-2 text-muted-foreground">
                      {Object.keys(adapter.counts).length
                        ? Object.entries(adapter.counts)
                            .map(([key, n]) => `${n} ${key}`)
                            .join(" · ")
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
