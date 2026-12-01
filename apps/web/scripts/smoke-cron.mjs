// End-to-end check of the DEM-10 acceptance criteria against a running app:
// the cron route refuses requests without CRON_SECRET, the no-op job writes an adapter_run row with
// it, and both /api/health and /health show that row.
//
//   BASE_URL=http://localhost:3000 CRON_SECRET=... node scripts/smoke-cron.mjs

const baseUrl = process.env.BASE_URL ?? "http://localhost:3000";
const secret = process.env.CRON_SECRET;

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

const health = await fetch(`${baseUrl}/api/health`);
const report = await health.json();
const noop = report.jobs?.find((job) => job.job === "noop");
assert(
  health.status === 200 && report.database?.ok === true,
  `GET /api/health -> ${health.status}`,
);
assert(noop?.ok === true, `/api/health lists the noop run (${JSON.stringify(noop)})`);

const page = await fetch(`${baseUrl}/health`);
const html = await page.text();
assert(page.status === 200 && html.includes('data-job="noop"'), `GET /health renders the noop row`);
