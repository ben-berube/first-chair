import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { RegistrySchema } from "@firstchair/resorts/schema";
import { describe, expect, it } from "vitest";
import type { MatchedArea, ResortMatch } from "./match.ts";
import { registryRef, replaceOpenSkiData } from "./registry.ts";

const area = (id: string, extra: Partial<MatchedArea> = {}): MatchedArea => ({
  id,
  name: id,
  osmIds: [],
  distanceKm: 0,
  reason: "name",
  ...extra,
});
const match = (areas: MatchedArea[], method: ResortMatch["method"] = "name"): ResortMatch => ({
  slug: "x",
  method,
  areas,
  nearest: [],
});

describe("registryRef", () => {
  it("leaves unmatched resorts alone", () => {
    expect(registryRef({ skiAreaIds: ["manual"] }, match([], "unmatched"))).toBeUndefined();
  });

  it("collects sorted ski area and OSM ids and a single Wikidata id", () => {
    const ref = registryRef(
      { skiAreaIds: [] },
      match([
        area("b", { osmIds: ["way/2"], wikidataId: "Q7" }),
        area("a", { osmIds: ["relation/1", "way/2"] }),
      ]),
    );
    expect(ref).toEqual({
      skiAreaIds: ["a", "b"],
      wikidataId: "Q7",
      osmIds: ["relation/1", "way/2"],
    });
  });

  it("keeps a hand-entered Wikidata id when matched areas disagree or have none", () => {
    const ref = registryRef(
      { skiAreaIds: [], wikidataId: "Q1" },
      match([area("a", { wikidataId: "Q2" }), area("b", { wikidataId: "Q3" })]),
    );
    expect(ref).toEqual({ skiAreaIds: ["a", "b"], wikidataId: "Q1" });
  });
});

describe("replaceOpenSkiData", () => {
  const text = `{
  "resorts": [
    {
      "slug": "a",
      "openSkiData": { "skiAreaIds": [] },
      "name": "A {not a brace}"
    },
    {
      "slug": "b",
      "openSkiData": {
        "skiAreaIds": ["x"],
        "osmIds": ["way/1"]
      }
    }
  ]
}
`;

  it("replaces only the named resort's object", () => {
    const out = replaceOpenSkiData(text, "b", { skiAreaIds: ["y"] });
    expect(JSON.parse(out).resorts[1].openSkiData).toEqual({ skiAreaIds: ["y"] });
    expect(out.slice(0, out.indexOf('"slug": "b"'))).toBe(
      text.slice(0, text.indexOf('"slug": "b"')),
    );
  });

  it("works on single-line objects next to braces in strings", () => {
    const out = replaceOpenSkiData(text, "a", { skiAreaIds: ["z"], wikidataId: "Q5" });
    expect(JSON.parse(out).resorts[0]).toEqual({
      slug: "a",
      openSkiData: { skiAreaIds: ["z"], wikidataId: "Q5" },
      name: "A {not a brace}",
    });
  });

  it("throws for an unknown slug", () => {
    expect(() => replaceOpenSkiData(text, "nope", { skiAreaIds: [] })).toThrow(/not found/);
  });

  it("produces a valid registry from the checked-in file", () => {
    const path = fileURLToPath(import.meta.resolve("@firstchair/resorts/data/resorts.json"));
    const out = replaceOpenSkiData(readFileSync(path, "utf8"), "copper-mountain", {
      skiAreaIds: ["abc"],
      wikidataId: "Q2362338",
      osmIds: ["way/531005986"],
    });
    const parsed = RegistrySchema.parse(JSON.parse(out));
    expect(
      parsed.resorts.find((r) => r.slug === "copper-mountain")?.openSkiData.skiAreaIds,
    ).toEqual(["abc"]);
  });
});
