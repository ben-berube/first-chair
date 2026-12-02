import { readFileSync, writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { AdapterValidationError, defineAdapter } from "../define.ts";
import { latestFixture, runFixture } from "../fixtures.ts";
import { exampleHtmlAdapter, exampleJsonAdapter } from "./index.ts";

const jsonFixture = latestFixture("example-json")!;
const htmlFixture = latestFixture("example-html")!;

async function fixtureCopy(edit: (feed: Record<string, unknown[]>) => void): Promise<string> {
  const feed = JSON.parse(readFileSync(jsonFixture, "utf8"));
  edit(feed);
  const path = join(await mkdtemp(join(tmpdir(), "adapters-")), "2026-12-01.json");
  writeFileSync(path, JSON.stringify(feed));
  return path;
}

describe("example JSON adapter against its fixture", () => {
  it("normalizes lifts, trails, and the snow report", async () => {
    const result = await runFixture(exampleJsonAdapter, jsonFixture);

    expect(result.lifts.map((l) => [l.sourceId, l.status])).toEqual([
      ["L01", "open"],
      ["L02", "hold"],
      ["L03", "closed"],
      ["L04", "scheduled"],
    ]);
    expect(result.lifts[0]).toEqual({
      resortSlug: "example-json",
      sourceId: "L01",
      name: "Gold Rush Express Lift",
      status: "open",
      waitMinutes: 5,
      hours: "8:30am - 4:00pm",
      observedAt: "2026-12-01T14:45:00.000Z",
    });
    expect(result.trails.map((t) => [t.sourceId, t.status, t.difficulty])).toEqual([
      ["100", "open", "green"],
      ["101", "groomed", "blue"],
      ["102", "closed", "double-black"],
      ["103", "open", "terrain-park"],
      ["104", "open", "black"],
    ]);
    expect(result.snow).toEqual({
      resortSlug: "example-json",
      new24h: 7.6,
      new48h: 17.8,
      new7d: 35.6,
      baseDepth: 81.3,
      seasonTotal: 154.9,
      surface: "Packed Powder",
      openLifts: 1,
      totalLifts: 4,
      openTrails: 4,
      totalTrails: 5,
      observedAt: "2026-12-01T14:45:00.000Z",
    });
  });

  it("fails the upstream Zod check, naming the field, when a required field is deleted", async () => {
    const path = await fixtureCopy((feed) => {
      delete (feed.lifts![1] as Record<string, unknown>).name;
    });

    const error = await runFixture(exampleJsonAdapter, path).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AdapterValidationError);
    expect((error as AdapterValidationError).stage).toBe("upstream");
    expect((error as Error).message).toMatchInlineSnapshot(`
      "example-json: upstream response failed validation
      ✖ Invalid input: expected string, received undefined
        → at lifts[1].name"
    `);
  });

  it("fails the contract check on output, naming the field, when an adapter has no upstream schema", async () => {
    const loose = defineAdapter({
      slug: "example-loose",
      source: { url: "https://status.example.com/feed.json", format: "json" },
      parse(body) {
        const feed = body as { lifts: { id: string; name: string; status: string }[] };
        return {
          lifts: feed.lifts.map((l) => ({ sourceId: l.id, name: l.name, status: "open" as const })),
          trails: [],
        };
      },
    });
    const path = await fixtureCopy((feed) => {
      delete (feed.lifts![2] as Record<string, unknown>).name;
    });

    await expect(runFixture(loose, path)).rejects.toThrow(
      "example-loose: adapter output failed validation\n✖ Invalid input: expected string, received undefined\n  → at lifts[2].name",
    );
  });
});

describe("example HTML adapter against its fixture", () => {
  it("scrapes the tables with cheerio", async () => {
    const result = await runFixture(exampleHtmlAdapter, htmlFixture);
    expect(result.lifts).toEqual([
      {
        resortSlug: "example-html",
        sourceId: "eagle",
        name: "American Eagle Express",
        status: "open",
        observedAt: "2026-12-01T15:10:00.000Z",
      },
      expect.objectContaining({ sourceId: "storm", status: "hold" }),
      expect.objectContaining({ sourceId: "alpine", status: "closed" }),
    ]);
    expect(result.trails.map((t) => [t.name, t.status, t.difficulty])).toEqual([
      ["Soliloquy", "open", "green"],
      ["Ptarmigan", "groomed", "blue"],
      ["Resolution Bowl", "closed", "black"],
    ]);
    expect(result.snow).toBeUndefined();
  });
});
