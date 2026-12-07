// The cams job for HLS cameras: grabs one frame from each archived HLS stream with ffmpeg and stores it like the
// Vercel cron does for stills. Runs on a GitHub Actions runner (.github/workflows/cams-hls.yml) because a Vercel
// function has no ffmpeg and decoding video there costs more than the frame is worth. Records its runs in
// adapter_run as job `cams-hls`, so the 10-minute cadence and the shared Blob write budget hold across both.
//
//   DATABASE_URL=postgres://... CAMS_BLOB_READ_WRITE_TOKEN=... pnpm --filter @firstchair/web cams:hls
//
// Without CAMS_BLOB_READ_WRITE_TOKEN it writes to the local frame store. FFMPEG_PATH overrides the ffmpeg binary.
import { existsSync } from "node:fs";

import { createDb } from "@firstchair/db";

import { createCamsJob } from "../src/lib/cron/jobs/cams.ts";
import { runCronJob } from "../src/lib/cron/run.ts";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL must be set");
  process.exit(1);
}

const db = createDb(url, { max: 1 });
try {
  const run = await runCronJob("cams-hls", createCamsJob({ kinds: ["hls"] }), db);
  if (!run.ok) process.exitCode = 1;
} finally {
  await db.$client.end();
}
