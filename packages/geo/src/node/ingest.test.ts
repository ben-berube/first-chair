import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { RegistrySchema } from "@firstchair/resorts/schema";
import { describe, expect, it } from "vitest";
import registry from "@firstchair/resorts/data/resorts.json";
import { GeoManifestSchema } from "../manifest.ts";
import type { ResortSummary } from "../summary.ts";
import { lift, offset, run, skiArea, square } from "../test-fixtures.ts";
import { runIngest } from "./ingest.ts";

const BUILD = "20261201T005514Z";

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), "geo-ingest-"));
  const cacheDir = join(root, "cache");
  const outDir = join(root, "data");
  const registryPath = join(root, "resorts.json");

  const resorts = RegistrySchema.parse(registry).resorts.filter((r) =>
    ["copper-mountain", "winter-park"].includes(r.slug),
  );
  await writeFile(registryPath, `${JSON.stringify({ groups: {}, resorts }, null, 2)}\n`);
  const [copperCenter, wpCenter] = ["copper-mountain", "winter-park"].map(
    (slug) => resorts.find((r) => r.slug === slug)!.center,
  );

  const copper = skiArea("copper-area", "Copper Mountain", square(copperCenter!, 3), {
    wikidataID: "Q2362338",
    sources: [{ type: "openstreetmap", id: "way/531005986" }],
  });
  const winterPark = skiArea("wp-area", "Winter Park Resort", square(wpCenter!, 3));
  const top = [...offset(copperCenter!, 0, -1), 3700];
  const bottom = [...offset(copperCenter!, 0, 1), 2960];
  const runs = [
    run("andys-encore", [top, bottom], [copper], { difficulty: "intermediate" }),
    run("nordic-loop", [top, bottom], [copper], { uses: ["nordic"] }),
    run("east-wall", [offset(copperCenter!, 1, 0), offset(copperCenter!, 1.2, 0)], [], {
      difficulty: "expert",
    }),
    run("wp-run", [wpCenter!, offset(wpCenter!, 0.5, 0)], [winterPark]),
    run(
      "nowhere",
      [
        [0, 0],
        [0.01, 0.01],
      ],
      [],
    ),
  ];
  const lifts = [
    lift("american-eagle", [bottom, top], [copper]),
    lift("wp-lift", [wpCenter!, offset(wpCenter!, 1, 0)], [winterPark]),
  ];

  const dir = join(cacheDir, BUILD);
  await mkdir(dir, { recursive: true });
  const fc = (features: unknown[]) =>
    gzipSync(JSON.stringify({ type: "FeatureCollection", features }));
  await writeFile(join(dir, "ski_areas.geojson.gz"), fc([copper, winterPark]));
  await writeFile(join(dir, "runs.geojson.gz"), fc(runs));
  await writeFile(join(dir, "lifts.geojson.gz"), fc(lifts));
  await writeFile(
    join(dir, "metadata.json"),
    JSON.stringify({ formatVersion: "16.0.0", run: { finishedAt: "2026-12-01T00:55:14.225Z" } }),
  );
  await writeFile(
    join(cacheDir, "last-download.json"),
    JSON.stringify({ build: BUILD, downloadedAt: "2026-12-01T15:44:19.000Z" }),
  );
  return { cacheDir, outDir, registryPath };
}

const readJson = async (path: string) => JSON.parse(await readFile(path, "utf8"));

describe("runIngest", () => {
  it("writes per-resort GeoJSON, a summary, a manifest, and registry ids", async () => {
    const paths = await fixture();
    const logs: string[] = [];
    const result = await runIngest({ ...paths, offline: true, log: (m) => logs.push(m) });

    expect(result.decision.kind).toBe("use-cache");
    expect(logs).toContain("Matched 2/2 resorts (100.0%) of 2 in the registry.");

    const dir = join(paths.outDir, "resorts", "copper-mountain");
    const runs = await readJson(join(dir, "runs.geojson"));
    expect(runs.features.map((f: { properties: { id: string } }) => f.properties.id)).toEqual([
      "andys-encore",
      "east-wall",
    ]);
    const lifts = await readJson(join(dir, "lifts.geojson"));
    expect(lifts.features).toHaveLength(1);
    expect(lifts.features[0].properties).not.toHaveProperty("skiAreas");
    const area = await readJson(join(dir, "area.geojson"));
    expect(area.features[0].properties.id).toBe("copper-area");

    const summary: ResortSummary = await readJson(join(dir, "summary.json"));
    expect(summary).toMatchObject({
      build: BUILD,
      runs: { total: 2, byDifficulty: { intermediate: 1, expert: 1 } },
      lifts: { total: 1, byType: { chair_lift: 1 } },
      elevation: { vertical: 740 },
    });

    const manifest = GeoManifestSchema.parse(await readJson(join(paths.outDir, "manifest.json")));
    expect(manifest.build).toBe(BUILD);
    expect(manifest.baseUrl).toBeNull();
    expect(manifest.source.downloadedAt).toBe("2026-12-01T15:44:19.000Z");
    expect(manifest.resorts["copper-mountain"]).toMatchObject({
      runs: 2,
      lifts: 1,
      files: { runs: `geo/${BUILD}/copper-mountain/runs.geojson` },
    });
    expect(Object.keys(manifest.resorts)).toEqual(["copper-mountain", "winter-park"]);

    expect(result.registryChanged).toBe(true);
    const updated = RegistrySchema.parse(await readJson(paths.registryPath));
    expect(updated.resorts.find((r) => r.slug === "copper-mountain")!.openSkiData).toEqual({
      skiAreaIds: ["copper-area"],
      wikidataId: "Q2362338",
      osmIds: ["way/531005986"],
    });
  });

  it("short-circuits once the build is processed, and --force reruns from the cache", async () => {
    const paths = await fixture();
    await runIngest({ ...paths, offline: true, log: () => {} });
    expect((await runIngest({ ...paths, offline: true, log: () => {} })).decision.kind).toBe(
      "up-to-date",
    );
    const forced = await runIngest({ ...paths, offline: true, force: true, log: () => {} });
    expect(forced.decision.kind).toBe("use-cache");
    expect(forced.registryChanged).toBe(false);
  });

  it("processes a single resort and keeps the registry untouched with writeRegistry off", async () => {
    const paths = await fixture();
    const before = await readFile(paths.registryPath, "utf8");
    const result = await runIngest({
      ...paths,
      offline: true,
      slugs: ["copper-mountain"],
      writeRegistry: false,
      log: () => {},
    });
    expect(result.matches?.map((m) => m.slug)).toEqual(["copper-mountain"]);
    expect(await readFile(paths.registryPath, "utf8")).toBe(before);
    const manifest = await readJson(join(paths.outDir, "manifest.json"));
    expect(Object.keys(manifest.resorts)).toEqual(["copper-mountain"]);
  });

  it("keeps nordic runs when asked", async () => {
    const paths = await fixture();
    await runIngest({ ...paths, offline: true, uses: "all", writeRegistry: false, log: () => {} });
    const runs = await readJson(join(paths.outDir, "resorts", "copper-mountain", "runs.geojson"));
    expect(runs.features).toHaveLength(3);
  });
});
