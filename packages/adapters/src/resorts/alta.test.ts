import { readFileSync, writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { describe, expect, it } from "vitest";

import { AdapterValidationError } from "../define.ts";
import { runFixture } from "../fixtures.ts";
import { alta } from "./alta.ts";
import { fixtureFor } from "./test-fixtures.ts";

const fixture = fixtureFor("alta");
const fetchedAt = "2026-12-02T12:00:00.000Z";

/** A copy of the page with the embedded `window.Alta` object edited. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function editedPage(edit: (data: any) => void): Promise<string> {
  const html = readFileSync(fixture, "utf8");
  const edited = html.replace(/window\.Alta = (\{.*\});/, (_, json: string) => {
    const data = JSON.parse(json);
    edit(data);
    return `window.Alta = ${JSON.stringify(data)};`;
  });
  return writePage(edited);
}

async function writePage(html: string): Promise<string> {
  const path = join(await mkdtemp(join(tmpdir(), "alta-")), basename(fixture));
  writeFileSync(path, html);
  return path;
}

describe("alta against its fixture", () => {
  it("reads the five lifts and their hours from the embedded status", async () => {
    const { lifts } = await runFixture(alta, fixture);

    expect(lifts.map((l) => [l.name, l.status])).toEqual([
      ["Sunnyside", "open"],
      ["Supreme", "open"],
      ["Sugarloaf", "open"],
      ["Collins", "open"],
      ["Wildcat", "open"],
    ]);
    expect(lifts.find((l) => l.name === "Supreme")).toEqual({
      resortSlug: "alta",
      sourceId: "3",
      name: "Supreme",
      status: "open",
      hours: "09:15 am - 03:30 pm",
      observedAt: fetchedAt,
    });
  });

  it("lists each run once, under the first lift that serves it", async () => {
    const { trails } = await runFixture(alta, fixture);

    expect(trails).toHaveLength(118);
    expect(trails.filter((t) => t.status === "open" || t.status === "groomed")).toHaveLength(99);
    expect(trails.filter((t) => t.zone === "Collins")).toHaveLength(51);
    expect(trails.find((t) => t.name === "Ballroom")).toEqual({
      resortSlug: "alta",
      sourceId: "107",
      name: "Ballroom",
      status: "closed",
      raw: "Closed",
      zone: "Collins",
      difficulty: "blue",
      groomed: false,
      observedAt: fetchedAt,
    });
    expect(trails.find((t) => t.name === "Sunnyside")).toMatchObject({
      status: "groomed",
      raw: "Groomed",
      groomed: true,
      difficulty: "green",
    });
  });

  it("reads the snow report at Alta's own report time", async () => {
    const { snow } = await runFixture(alta, fixture);

    expect(snow).toEqual({
      resortSlug: "alta",
      new24h: 0,
      baseDepth: 94,
      seasonTotal: 195.6,
      openLifts: 5,
      totalLifts: 5,
      openTrails: 99,
      totalTrails: 118,
      observedAt: "2026-12-02T19:00:00.000Z",
    });
  });
});

describe("Alta page changes fail loudly", () => {
  it("refuses a page that no longer embeds window.Alta", async () => {
    const html = readFileSync(fixture, "utf8").replace(/window\.Alta = /g, "window.AltaV2 = ");
    await expect(runFixture(alta, await writePage(html))).rejects.toThrow(
      "alta: the status page no longer embeds window.Alta =",
    );
  });

  it("refuses an embedded object that is no longer JSON", async () => {
    const html = readFileSync(fixture, "utf8").replace(
      /window\.Alta = \{/,
      "window.Alta = {liftStatus: undefined, ",
    );
    await expect(runFixture(alta, await writePage(html))).rejects.toThrow(
      /alta: window\.Alta = is not JSON/,
    );
  });

  it("names the field when a lift loses its open flag", async () => {
    const path = await editedPage((data) => {
      delete data.liftStatus.lifts[1].open;
    });
    const error = await runFixture(alta, path).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AdapterValidationError);
    expect((error as AdapterValidationError).stage).toBe("upstream");
    expect((error as Error).message).toContain("→ at liftStatus.lifts[1].open");
  });

  it("refuses a report time in a new format", async () => {
    const path = await editedPage((data) => {
      data.conditions.dated_at = "Dec 2, 2026 12:00";
    });
    await expect(runFixture(alta, path)).rejects.toThrow(
      'unrecognized local time "Dec 2, 2026 12:00"',
    );
  });
});
