import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import {
  AdapterValidationError,
  defineAdapter,
  sourceUrls,
  type AdapterContext,
} from "./define.ts";

const fetchedAt = new Date("2026-12-01T17:00:00.000Z");

function context(body: unknown): AdapterContext {
  return {
    now: () => fetchedAt,
    fetchJson: vi.fn(async () => body) as AdapterContext["fetchJson"],
    fetchHtml: vi.fn(async () => String(body)),
  };
}

const custom = (result: unknown) =>
  defineAdapter({ slug: "copper-mountain", fetchStatus: () => result as never });

describe("defineAdapter", () => {
  it("rejects slugs that aren't kebab-case", () => {
    expect(() => custom({}).slug).not.toThrow();
    expect(() =>
      defineAdapter({ slug: "Copper Mountain", fetchStatus: () => ({ lifts: [], trails: [] }) }),
    ).toThrow(/must be kebab-case/);
  });

  it("marks the adapter live and keeps its source for the recorder", () => {
    const adapter = defineAdapter({
      slug: "copper-mountain",
      source: { url: "https://example.com/feed.json", format: "json" },
      parse: () => ({ lifts: [], trails: [] }),
    });
    expect(adapter.coverage).toBe("live");
    expect(adapter.source).toEqual({ url: "https://example.com/feed.json", format: "json" });
    expect(custom({}).source).toBeUndefined();
  });

  it("fills resortSlug and observedAt, preferring the item, then the result, then the fetch time", async () => {
    const adapter = custom({
      observedAt: "2026-12-01T09:30:00-07:00",
      lifts: [
        { sourceId: "a", name: "A", status: "open" },
        {
          sourceId: "b",
          name: "B",
          status: "closed",
          observedAt: new Date("2026-12-01T16:00:00Z"),
        },
      ],
      trails: [],
      snow: { new24h: 10 },
    });
    const result = await adapter.fetchStatus(context(null));
    expect(result.lifts).toEqual([
      {
        resortSlug: "copper-mountain",
        sourceId: "a",
        name: "A",
        status: "open",
        observedAt: "2026-12-01T16:30:00.000Z",
      },
      {
        resortSlug: "copper-mountain",
        sourceId: "b",
        name: "B",
        status: "closed",
        observedAt: "2026-12-01T16:00:00.000Z",
      },
    ]);
    expect(result.snow).toEqual({
      resortSlug: "copper-mountain",
      new24h: 10,
      observedAt: "2026-12-01T16:30:00.000Z",
    });

    const bare = await custom({
      lifts: [{ sourceId: "a", name: "A", status: "open" }],
      trails: [],
      snow: null,
    }).fetchStatus(context(null));
    expect(bare.lifts[0]?.observedAt).toBe(fetchedAt.toISOString());
    expect(bare).not.toHaveProperty("snow");
  });

  it.each([
    [
      "an unknown status",
      { lifts: [{ sourceId: "a", name: "A", status: "spinning" }], trails: [] },
      "lifts[0].status",
    ],
    [
      "an empty name",
      { lifts: [{ sourceId: "a", name: "  ", status: "open" }], trails: [] },
      "lifts[0].name",
    ],
    ["a negative depth", { lifts: [], trails: [], snow: { baseDepth: -1 } }, "snow.baseDepth"],
    [
      "an unparseable time",
      {
        lifts: [],
        trails: [{ sourceId: "t", name: "T", status: "open", observedAt: "yesterday" }],
      },
      "trails[0].observedAt",
    ],
    [
      "an invalid Date",
      { lifts: [], trails: [], observedAt: new Date("nope"), snow: {} },
      "snow.observedAt",
    ],
    [
      "an unknown field",
      { lifts: [{ sourceId: "a", name: "A", status: "open", colour: "red" }], trails: [] },
      "lifts[0]",
    ],
    ["a missing list", { lifts: [] }, "trails"],
    [
      "duplicate sourceIds",
      {
        lifts: [
          { sourceId: "a", name: "A", status: "open" },
          { sourceId: "a", name: "A2", status: "open" },
        ],
        trails: [],
      },
      "lifts[1].sourceId",
    ],
  ])("rejects %s with the path in the message", async (_, parsed, path) => {
    const error = await custom(parsed)
      .fetchStatus(context(null))
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AdapterValidationError);
    expect((error as AdapterValidationError).stage).toBe("output");
    expect((error as Error).message).toMatch(
      /^copper-mountain: adapter output failed validation\n/,
    );
    expect((error as Error).message).toContain(`→ at ${path}`);
  });

  it("hands parse the upstream body checked against its schema, and the signal to fetch", async () => {
    const parse = vi.fn(() => ({ lifts: [], trails: [] }));
    const adapter = defineAdapter({
      slug: "copper-mountain",
      source: { url: "https://example.com/feed.json", format: "json" },
      schema: z.object({ n: z.coerce.number() }),
      parse,
    });
    const ctx = { ...context({ n: "3" }), signal: new AbortController().signal };
    await adapter.fetchStatus(ctx);
    expect(ctx.fetchJson).toHaveBeenCalledWith("https://example.com/feed.json", {
      signal: ctx.signal,
    });
    expect(parse).toHaveBeenCalledWith({ n: 3 }, ctx);
  });

  it("fetches every URL of a multi-URL source and hands parse the bodies by name", async () => {
    const parse = vi.fn(() => ({ lifts: [], trails: [] }));
    const urls = { lifts: "https://example.com/lifts", snow: "https://example.com/snow" };
    const adapter = defineAdapter({
      slug: "copper-mountain",
      source: { urls, format: "json" },
      schema: z.object({ lifts: z.array(z.string()), snow: z.object({ base: z.number() }) }),
      parse,
    });
    const bodies: Record<string, unknown> = { [urls.lifts]: ["Eagle"], [urls.snow]: { base: 18 } };
    const ctx: AdapterContext = {
      ...context(null),
      fetchJson: vi.fn(async (url: string) => bodies[url]) as AdapterContext["fetchJson"],
    };

    await adapter.fetchStatus(ctx);
    expect(parse).toHaveBeenCalledWith({ lifts: ["Eagle"], snow: { base: 18 } }, ctx);
    expect(adapter.source).toEqual({ urls, format: "json" });
    expect(sourceUrls(adapter.source!)).toEqual(urls);
    expect(sourceUrls({ url: "https://example.com/feed", format: "html" })).toEqual({
      body: "https://example.com/feed",
    });

    bodies[urls.snow] = { base: "deep" };
    await expect(adapter.fetchStatus(ctx)).rejects.toThrow(
      /upstream response failed validation[\s\S]*→ at snow\.base/,
    );
  });

  it("loads HTML into cheerio for HTML sources", async () => {
    const adapter = defineAdapter({
      slug: "copper-mountain",
      source: { url: "https://example.com/status", format: "html" },
      parse: ($) => ({
        lifts: $("li")
          .toArray()
          .map((el) => ({ sourceId: $(el).text(), name: $(el).text(), status: "open" as const })),
        trails: [],
      }),
    });
    const result = await adapter.fetchStatus(context("<ul><li>Eagle</li><li>Storm</li></ul>"));
    expect(result.lifts.map((l) => l.name)).toEqual(["Eagle", "Storm"]);
  });

  it("validates cameras when the adapter provides them", async () => {
    const camera = {
      id: "summit-cam",
      resortSlug: "copper-mountain",
      name: "Summit",
      kind: "jpeg",
      url: "https://example.com/cam.jpg",
      position: [-106.15, 39.47, 3700],
      attribution: "Copper Mountain",
      attributionUrl: "https://www.coppercolorado.com/the-mountain/webcams/",
    };
    const withCameras = (cams: unknown[]) =>
      defineAdapter({
        slug: "copper-mountain",
        fetchStatus: () => ({ lifts: [], trails: [] }),
        fetchCameras: () => cams as never,
      });
    await expect(withCameras([camera]).fetchCameras!(context(null))).resolves.toEqual([camera]);
    await expect(
      withCameras([{ ...camera, url: "http://insecure" }]).fetchCameras!(context(null)),
    ).rejects.toThrow(/camera list failed validation[\s\S]*→ at \[0\]\.url/);
    expect(custom({}).fetchCameras).toBeUndefined();
  });
});
