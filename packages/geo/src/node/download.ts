import { createWriteStream } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import {
  OPENSKIDATA_FILES,
  OPENSKIDATA_GEOJSON_URL,
  OPENSKIDATA_METADATA_URL,
  OpenSkiDataMetadataSchema,
  USER_AGENT,
  type OpenSkiDataFile,
  type OpenSkiDataMetadata,
} from "../openskidata/source.ts";

export type BuildFiles = Record<OpenSkiDataFile, string>;

export type CacheState = {
  /** Build whose files are all present in the cache. */
  build?: string;
  lastDownloadAt?: string;
};

const LAST_DOWNLOAD = "last-download.json";

export async function fetchMetadata(fetchImpl: typeof fetch = fetch): Promise<OpenSkiDataMetadata> {
  const res = await fetchImpl(OPENSKIDATA_METADATA_URL, { headers: { "user-agent": USER_AGENT } });
  if (!res.ok) throw new Error(`GET ${OPENSKIDATA_METADATA_URL} failed: ${res.status}`);
  return OpenSkiDataMetadataSchema.parse(await res.json());
}

export function buildFiles(cacheDir: string, build: string): BuildFiles {
  const dir = join(cacheDir, build);
  return {
    skiAreas: join(dir, OPENSKIDATA_FILES.skiAreas),
    runs: join(dir, OPENSKIDATA_FILES.runs),
    lifts: join(dir, OPENSKIDATA_FILES.lifts),
  };
}

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

export async function readCacheState(cacheDir: string): Promise<CacheState> {
  let record: { build?: string; downloadedAt?: string };
  try {
    record = JSON.parse(await readFile(join(cacheDir, LAST_DOWNLOAD), "utf8"));
  } catch {
    return {};
  }
  const complete =
    record.build !== undefined &&
    (await Promise.all(Object.values(buildFiles(cacheDir, record.build)).map(exists))).every(
      Boolean,
    );
  return { build: complete ? record.build : undefined, lastDownloadAt: record.downloadedAt };
}

export async function readCachedMetadata(cacheDir: string): Promise<OpenSkiDataMetadata> {
  const { build } = await readCacheState(cacheDir);
  if (!build) throw new Error(`no complete download in ${cacheDir}; run without --offline first`);
  return OpenSkiDataMetadataSchema.parse(
    JSON.parse(await readFile(join(cacheDir, build, "metadata.json"), "utf8")),
  );
}

async function downloadFile(url: string, dest: string, fetchImpl: typeof fetch): Promise<number> {
  const res = await fetchImpl(url, { headers: { "user-agent": USER_AGENT } });
  if (!res.ok || !res.body) throw new Error(`GET ${url} failed: ${res.status}`);
  const part = `${dest}.part`;
  await pipeline(Readable.fromWeb(res.body as ReadableStream<Uint8Array>), createWriteStream(part));
  const { size } = await stat(part);
  const expected = Number(res.headers.get("content-length") ?? NaN);
  if (Number.isFinite(expected) && size !== expected) {
    throw new Error(`${url}: got ${size} bytes, expected ${expected}`);
  }
  await rename(part, dest);
  return size;
}

/**
 * Downloads the compressed ski areas, runs, and lifts for one build into `<cacheDir>/<build>/`,
 * records the download time, and deletes older builds.
 */
export async function downloadBuild(input: {
  cacheDir: string;
  build: string;
  metadata: OpenSkiDataMetadata;
  fetchImpl?: typeof fetch;
  log?: (msg: string) => void;
}): Promise<BuildFiles> {
  const { cacheDir, build, metadata, fetchImpl = fetch, log = () => {} } = input;
  const dir = join(cacheDir, build);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "metadata.json"), JSON.stringify(metadata, null, 2));
  const files = buildFiles(cacheDir, build);
  for (const key of Object.keys(OPENSKIDATA_FILES) as OpenSkiDataFile[]) {
    const url = OPENSKIDATA_GEOJSON_URL + OPENSKIDATA_FILES[key];
    const started = Date.now();
    const size = await downloadFile(url, files[key], fetchImpl);
    log(
      `  ${OPENSKIDATA_FILES[key]}: ${(size / 1e6).toFixed(1)} MB in ${((Date.now() - started) / 1000).toFixed(1)}s`,
    );
  }
  await writeFile(
    join(cacheDir, LAST_DOWNLOAD),
    JSON.stringify({ build, downloadedAt: new Date().toISOString() }, null, 2),
  );
  for (const entry of await readdir(cacheDir, { withFileTypes: true })) {
    if (entry.isDirectory() && entry.name !== build) {
      await rm(join(cacheDir, entry.name), { recursive: true, force: true });
    }
  }
  return files;
}
