import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { OPENSKIDATA_FILES } from "../openskidata/source.ts";
import { buildFiles, downloadBuild, readCacheState } from "./download.ts";

const metadata = { formatVersion: "16.0.0", run: { finishedAt: "2026-12-01T00:55:14.225Z" } };

function fakeFetch(bodies: Record<string, string>, lie = false) {
  const requested: string[] = [];
  const impl = (async (input: string | URL | Request) => {
    const url = String(input);
    requested.push(url);
    const name = url.split("/").pop()!;
    const body = bodies[name];
    if (body === undefined) return new Response("missing", { status: 404 });
    const length = Buffer.byteLength(body) + (lie ? 1 : 0);
    return new Response(body, { headers: { "content-length": String(length) } });
  }) as typeof fetch;
  return { impl, requested };
}

const bodies = Object.fromEntries(
  Object.values(OPENSKIDATA_FILES).map((f) => [f, `bytes of ${f}`]),
);

describe("downloadBuild", () => {
  it("downloads every file into the build directory and records the time", async () => {
    const cacheDir = await mkdtemp(join(tmpdir(), "geo-dl-"));
    await mkdir(join(cacheDir, "20261130T005000Z"));
    const { impl, requested } = fakeFetch(bodies);
    const files = await downloadBuild({
      cacheDir,
      build: "20261201T005514Z",
      metadata,
      fetchImpl: impl,
    });

    expect(requested).toEqual(
      Object.values(OPENSKIDATA_FILES).map((f) => `https://tiles.openskimap.org/geojson/${f}`),
    );
    expect(await readFile(files.runs, "utf8")).toBe("bytes of runs.geojson.gz");
    expect(await readdir(cacheDir)).toEqual(expect.not.arrayContaining(["20261130T005000Z"]));
    const state = await readCacheState(cacheDir);
    expect(state.build).toBe("20261201T005514Z");
    expect(Date.parse(state.lastDownloadAt!)).toBeGreaterThan(Date.now() - 60_000);
  });

  it("fails on a short read and leaves no complete build behind", async () => {
    const cacheDir = await mkdtemp(join(tmpdir(), "geo-dl-"));
    const { impl } = fakeFetch(bodies, true);
    await expect(
      downloadBuild({ cacheDir, build: "B", metadata, fetchImpl: impl }),
    ).rejects.toThrow(/expected/);
    expect(await readCacheState(cacheDir)).toEqual({});
  });

  it("fails on an HTTP error", async () => {
    const cacheDir = await mkdtemp(join(tmpdir(), "geo-dl-"));
    const { impl } = fakeFetch({});
    await expect(
      downloadBuild({ cacheDir, build: "B", metadata, fetchImpl: impl }),
    ).rejects.toThrow(/404/);
  });
});

describe("readCacheState", () => {
  it("reports the last download but no usable build when files are missing", async () => {
    const cacheDir = await mkdtemp(join(tmpdir(), "geo-dl-"));
    await writeFile(
      join(cacheDir, "last-download.json"),
      JSON.stringify({ build: "B", downloadedAt: "2026-12-01T06:00:00.000Z" }),
    );
    await mkdir(join(cacheDir, "B"));
    await writeFile(buildFiles(cacheDir, "B").skiAreas, "x");
    expect(await readCacheState(cacheDir)).toEqual({
      build: undefined,
      lastDownloadAt: "2026-12-01T06:00:00.000Z",
    });
  });
});
