import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { getResort, RESORTS } from "@firstchair/resorts";
import { describe, expect, it } from "vitest";

import { defineAdapter } from "./define.ts";
import { EXAMPLE_ADAPTERS } from "./examples/index.ts";
import {
  fixtureContext,
  fixturePath,
  latestFixture,
  listFixtures,
  recordFixture,
  runFixture,
} from "./fixtures.ts";
import { ADAPTERS, getAdapter, hasAdapter, nullAdapter } from "./registry.ts";

describe("adapter registry", () => {
  it("only registers adapters for resorts in the registry, once each", () => {
    for (const adapter of ADAPTERS) expect(getResort(adapter.slug), adapter.slug).toBeDefined();
    expect(new Set(ADAPTERS.map((a) => a.slug)).size).toBe(ADAPTERS.length);
  });

  it("never registers the example adapters", () => {
    for (const example of EXAMPLE_ADAPTERS) expect(hasAdapter(example.slug)).toBe(false);
  });

  it("falls back to the null adapter, which reports no coverage and no data", async () => {
    const unwired = RESORTS.find((r) => !hasAdapter(r.slug))!;
    const adapter = getAdapter(unwired.slug);
    expect(adapter).toMatchObject({ slug: unwired.slug, coverage: "none" });
    await expect(
      adapter.fetchStatus(fixtureContext(latestFixture("example-json")!)),
    ).resolves.toEqual({
      lifts: [],
      trails: [],
    });
    expect(nullAdapter("eldora")).toMatchObject({ slug: "eldora", coverage: "none" });
  });
});

describe.each(
  [...ADAPTERS, ...EXAMPLE_ADAPTERS].map((adapter) => [adapter.slug, adapter] as const),
)("%s", (slug, adapter) => {
  it("ships a recorded fixture", () => {
    expect(
      listFixtures(slug).length,
      `record one with pnpm adapters:record ${slug}`,
    ).toBeGreaterThan(0);
  });

  it("parses every recorded fixture into the contract", async () => {
    for (const path of listFixtures(slug)) {
      const result = await runFixture(adapter, path);
      expect(result.lifts.length + result.trails.length, path).toBeGreaterThan(0);
    }
  });
});

describe("recordFixture", () => {
  const now = new Date("2026-12-01T18:30:00Z");
  const jsonAdapter = defineAdapter({
    slug: "copper-mountain",
    source: { url: "https://example.com/feed.json", format: "json" },
    parse: () => ({ lifts: [], trails: [] }),
  });

  it("saves the raw JSON response, pretty-printed, under <slug>/<date>.json", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fixtures-"));
    const requested: string[] = [];
    const http = {
      fetchText: async (url: string) => {
        requested.push(url);
        return '{"lifts":[{"id":1}]}';
      },
    };
    const { path } = await recordFixture(jsonAdapter, { http, now, dir });
    expect(path).toBe(join(dir, "copper-mountain", "2026-12-01.json"));
    expect(requested).toEqual(["https://example.com/feed.json"]);
    expect(await readFile(path, "utf8")).toBe(
      '{\n  "lifts": [\n    {\n      "id": 1\n    }\n  ]\n}\n',
    );
    expect(latestFixture("copper-mountain", dir)).toBe(path);
  });

  it("saves HTML untouched as .html", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fixtures-"));
    const adapter = defineAdapter({
      slug: "eldora",
      source: { url: "https://example.com/status", format: "html" },
      parse: () => ({ lifts: [], trails: [] }),
    });
    const { path } = await recordFixture(adapter, {
      http: { fetchText: async () => "<p>x</p>" },
      now,
      dir,
    });
    expect(path).toBe(fixturePath("eldora", "2026-12-01", "html", dir));
    expect(await readFile(path, "utf8")).toBe("<p>x</p>");
  });

  it("saves a multi-URL source as one JSON object keyed by name, and replays each part", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fixtures-"));
    const urls = { lifts: "https://example.com/lifts", snow: "https://example.com/snow" };
    const bodies: Record<string, string> = {
      [urls.lifts]: '[{"id":"a","name":"Eagle"}]',
      [urls.snow]: '{"base":18}',
    };
    const adapter = defineAdapter({
      slug: "copper-mountain",
      source: { urls, format: "json" },
      parse: (feed) => {
        const { lifts } = feed as { lifts: { id: string; name: string }[] };
        return {
          lifts: lifts.map((l) => ({ sourceId: l.id, name: l.name, status: "open" as const })),
          trails: [],
        };
      },
    });

    const { path } = await recordFixture(adapter, {
      http: { fetchText: async (url: string) => bodies[url]! },
      now,
      dir,
    });
    expect(JSON.parse(await readFile(path, "utf8"))).toEqual({
      lifts: [{ id: "a", name: "Eagle" }],
      snow: { base: 18 },
    });
    expect((await runFixture(adapter, path)).lifts.map((l) => l.name)).toEqual(["Eagle"]);

    const ctx = fixtureContext(path, { source: adapter.source });
    await expect(ctx.fetchJson(urls.snow)).resolves.toEqual({ base: 18 });
    await expect(ctx.fetchJson("https://example.com/other")).rejects.toThrow(
      "2026-12-01.json has no response recorded for https://example.com/other",
    );
  });

  it("refuses adapters without a source", async () => {
    await expect(recordFixture(nullAdapter("eldora"))).rejects.toThrow(/no source to record/);
  });
});

describe("fixtureContext", () => {
  it("serves a fixture only through the matching fetcher", async () => {
    const html = fixtureContext(latestFixture("example-html")!);
    await expect(html.fetchJson("https://example.com")).rejects.toThrow(/is not JSON/);
    const json = fixtureContext(latestFixture("example-json")!);
    await expect(json.fetchHtml("https://example.com")).rejects.toThrow(/is not HTML/);
    expect(json.now().toISOString()).toBe("2026-12-01T12:00:00.000Z");
  });
});
