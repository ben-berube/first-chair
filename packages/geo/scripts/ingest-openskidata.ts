// Daily OpenSkiData ingest: match registry resorts to ski areas, write per-resort GeoJSON,
// publish to Vercel Blob when BLOB_READ_WRITE_TOKEN is set. See packages/geo/README.md.
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DOWNHILL_USES, type UseFilter } from "../src/filter.ts";
import { runIngest } from "../src/node/ingest.ts";

const USAGE = `Usage: pnpm --filter @firstchair/geo ingest-openskidata [options]

  --resort <slug>   Only this resort (repeatable). Default: every resort in the registry.
  --uses <list>     Run uses to keep: comma-separated, or "all". Default: ${DOWNHILL_USES.join(",")}.
  --force           Reprocess even if this build is already published. Still one download a day.
  --offline         Reuse the cached download without checking metadata.json.
  --check           Report whether there is a new build to process, then exit.
  --rematch         Ignore ids already in the registry and match by name and location.
  --no-registry     Don't write matched ids back to packages/resorts/data/resorts.json.
  --no-upload       Don't publish to Vercel Blob even if BLOB_READ_WRITE_TOKEN is set.
  --out <dir>       Output directory. Default: packages/geo/data.
  --cache-dir <dir> Download cache. Default: packages/geo/.cache/openskidata.`;

const { values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== "--"),
  options: {
    resort: { type: "string", multiple: true },
    uses: { type: "string" },
    force: { type: "boolean", default: false },
    offline: { type: "boolean", default: false },
    check: { type: "boolean", default: false },
    rematch: { type: "boolean", default: false },
    "no-registry": { type: "boolean", default: false },
    "no-upload": { type: "boolean", default: false },
    out: { type: "string" },
    "cache-dir": { type: "string" },
    help: { type: "boolean", short: "h", default: false },
  },
});

if (values.help) {
  console.log(USAGE);
  process.exit(0);
}

const pkg = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const uses: UseFilter =
  values.uses === undefined
    ? DOWNHILL_USES
    : values.uses === "all"
      ? "all"
      : values.uses.split(",").map((u) => u.trim());

const result = await runIngest({
  slugs: values.resort?.flatMap((s) => s.split(",")),
  uses,
  force: values.force,
  offline: values.offline,
  check: values.check,
  rematch: values.rematch,
  writeRegistry: !values["no-registry"],
  registryPath: fileURLToPath(import.meta.resolve("@firstchair/resorts/data/resorts.json")),
  outDir: values.out ?? pkg("data"),
  cacheDir: values["cache-dir"] ?? pkg(".cache/openskidata"),
  blobToken: values["no-upload"] ? undefined : process.env.BLOB_READ_WRITE_TOKEN || undefined,
});

if (process.env.GITHUB_OUTPUT) {
  const skip = result.decision.kind === "up-to-date" || result.decision.kind === "throttled";
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `build=${result.build}\nskip=${skip}\nregistry-changed=${result.registryChanged ?? false}\n`,
  );
}
