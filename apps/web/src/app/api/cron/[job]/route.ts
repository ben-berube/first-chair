import { getDb, isDatabaseConfigured } from "@firstchair/db";

import { isAuthorizedCronRequest } from "@/lib/cron/auth";
import { getCronJob } from "@/lib/cron/registry";
import { runCronJob } from "@/lib/cron/run";

export const dynamic = "force-dynamic";

export async function GET(request: Request, ctx: RouteContext<"/api/cron/[job]">) {
  // Authorize before resolving the job so unauthenticated callers can't probe job names.
  if (!isAuthorizedCronRequest(request, process.env.CRON_SECRET)) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  const { job: name } = await ctx.params;
  const job = getCronJob(name);
  if (!job) {
    return Response.json({ error: `unknown job: ${name}` }, { status: 404 });
  }

  const run = await runCronJob(name, job, isDatabaseConfigured() ? getDb() : null);
  return Response.json(
    {
      job: run.job,
      ok: run.ok,
      runId: run.runId,
      persisted: run.persisted,
      durationMs: run.durationMs,
      counts: run.counts,
      error: run.error,
    },
    { status: run.ok ? 200 : 500 },
  );
}

export const POST = GET;
