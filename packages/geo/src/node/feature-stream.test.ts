import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { parseFeatureCollection, streamGzipFeatures } from "./feature-stream.ts";

async function* chunked(text: string, size: number) {
  const bytes = Buffer.from(text, "utf8");
  for (let i = 0; i < bytes.length; i += size) yield bytes.subarray(i, i + size);
}

async function collect<T>(gen: AsyncIterable<T>): Promise<T[]> {
  const out: T[] = [];
  for await (const x of gen) out.push(x);
  return out;
}

const features = [
  {
    type: "Feature",
    properties: { name: 'Brace } bracket ] quote " backslash \\' },
    geometry: null,
  },
  {
    type: "Feature",
    properties: { name: "Kitzbühel 富良野スキー場 ⛷" },
    geometry: { type: "Point", coordinates: [1, 2] },
  },
  { type: "Feature", properties: { nested: { a: [{ b: [] }] } }, geometry: null },
];

describe("parseFeatureCollection", () => {
  it.each([1, 2, 3, 7, 64, 1 << 20])("yields every feature with %i-byte chunks", async (size) => {
    const text = JSON.stringify({
      type: "FeatureCollection",
      bbox: [0, 0, 1, 1],
      crs: { a: {} },
      features,
    });
    expect(await collect(parseFeatureCollection(chunked(text, size)))).toEqual(features);
  });

  it("reads the one-feature-per-line layout OpenSkiData publishes", async () => {
    const text = `{"type": "FeatureCollection", "features":[\n${features.map((f) => JSON.stringify(f)).join(",\n")}\n]}\n`;
    expect(await collect(parseFeatureCollection(chunked(text, 5)))).toEqual(features);
  });

  it("handles an empty collection", async () => {
    const text = '{"type":"FeatureCollection","features":[]}';
    expect(await collect(parseFeatureCollection(chunked(text, 4)))).toEqual([]);
  });

  it("rejects a truncated download", async () => {
    const text = JSON.stringify({ type: "FeatureCollection", features }).slice(0, -20);
    await expect(collect(parseFeatureCollection(chunked(text, 16)))).rejects.toThrow(/truncated/);
  });
});

describe("streamGzipFeatures", () => {
  it("streams features out of a gzipped file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "geo-stream-"));
    const file = join(dir, "runs.geojson.gz");
    await writeFile(file, gzipSync(JSON.stringify({ type: "FeatureCollection", features })));
    expect(await collect(streamGzipFeatures(file))).toEqual(features);
  });

  it("surfaces a missing file as an error", async () => {
    await expect(collect(streamGzipFeatures("/nonexistent/runs.geojson.gz"))).rejects.toThrow(
      /ENOENT/,
    );
  });
});
