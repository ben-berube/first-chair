// End-to-end check of the cron route and health page against a running app. The cron route refuses
// requests without CRON_SECRET and runs the no-op and status jobs with it; /api/health and /health
// respond 200; /api/resorts/<slug>/status answers every registry resort with an edge-cacheable body.
// With DATABASE_URL set the run must land in adapter_run and show on /health; without it the run is
// only logged and health reports the database as not configured.
//
//   BASE_URL=http://localhost:3000 CRON_SECRET=... [DATABASE_URL=...] node scripts/smoke-cron.mjs

const baseUrl = process.env.BASE_URL ?? "http://localhost:3000";
const secret = process.env.CRON_SECRET;
const expectDatabase = Boolean(process.env.DATABASE_URL);

if (!secret) {
  console.error("CRON_SECRET must be set");
  process.exit(1);
}

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL ${message}`);
    process.exit(1);
  }
  console.log(`ok   ${message}`);
}

console.log(`mode: ${expectDatabase ? "database" : "no database"}`);

const unauthorized = await fetch(`${baseUrl}/api/cron/noop`);
assert(unauthorized.status === 401, `GET /api/cron/noop without secret -> ${unauthorized.status}`);

const wrong = await fetch(`${baseUrl}/api/cron/noop`, {
  headers: { authorization: "Bearer wrong" },
});
assert(wrong.status === 401, `GET /api/cron/noop with wrong secret -> ${wrong.status}`);

const run = await fetch(`${baseUrl}/api/cron/noop`, {
  headers: { authorization: `Bearer ${secret}` },
});
const runBody = await run.json();
assert(
  run.status === 200 && runBody.ok === true,
  `GET /api/cron/noop with secret -> ${run.status}`,
);
assert(
  runBody.persisted === expectDatabase,
  `noop run persisted=${runBody.persisted} (runId ${runBody.runId})`,
);

const health = await fetch(`${baseUrl}/api/health`);
const report = await health.json();
assert(health.status === 200 && report.ok === true, `GET /api/health -> ${health.status}`);
assert(Boolean(report.version?.app), `/api/health reports version ${report.version?.app}`);
assert(report.cron?.reachable === true, `/api/health reports the cron route reachable`);

const page = await fetch(`${baseUrl}/health`);
const html = await page.text();
assert(page.status === 200, `GET /health -> ${page.status}`);

if (expectDatabase) {
  const noop = report.jobs?.find((job) => job.job === "noop");
  assert(report.database?.status === "connected", `database ${report.database?.status}`);
  assert(noop?.ok === true, `/api/health lists the noop run (${JSON.stringify(noop)})`);
  assert(html.includes('data-job="noop"'), `/health renders the noop row`);
} else {
  assert(report.database?.status === "not_configured", `database ${report.database?.status}`);
  assert(
    html.includes('data-status="not_configured"'),
    `/health says the database is not configured`,
  );
}

const statusJob = await fetch(`${baseUrl}/api/cron/status`, {
  headers: { authorization: `Bearer ${secret}` },
});
const statusJobBody = await statusJob.json();
assert(
  statusJob.status === 200 && statusJobBody.ok === true,
  `GET /api/cron/status with secret -> ${statusJob.status} ${JSON.stringify(statusJobBody.counts)}`,
);

const resort = await fetch(`${baseUrl}/api/resorts/copper-mountain/status`);
const resortBody = await resort.json();
assert(
  resort.status === 200 && resortBody.resortSlug === "copper-mountain",
  `GET /api/resorts/copper-mountain/status -> ${resort.status} (coverage ${resortBody.coverage})`,
);
assert(
  ["lifts", "trails", "snow", "observedAt", "fetchedAt", "stale", "coverage"].every(
    (k) => k in resortBody,
  ),
  `resort status has the uniform shape`,
);
const cacheControl = resort.headers.get("cache-control") ?? "";
assert(cacheControl.includes("s-maxage=60"), `resort status cache-control: ${cacheControl}`);

const unknownResort = await fetch(`${baseUrl}/api/resorts/not-a-resort/status`);
assert(
  unknownResort.status === 404,
  `GET /api/resorts/not-a-resort/status -> ${unknownResort.status}`,
);
