import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { RegistrySchema } from "@firstchair/resorts/schema";
import { describe, expect, it } from "vitest";

import { setResortField } from "./registry.ts";

const text = `{
  "resorts": [
    {
      "slug": "a",
      "openSkiData": { "skiAreaIds": ["x"] },
      "weatherPoints": { "base": [1, 2, 3], "summit": [4, 5, 6] }
    },
    {
      "slug": "b",
      "name": "B [with] {brackets}",
      "weatherPoints": { "base": [1, 2, 3], "summit": [4, 5, 6] },
      "snotelStationIds": ["1:CO:SNTL"]
    }
  ]
}`;

describe("setResortField", () => {
  it("appends a missing field to the named resort only", () => {
    const out = setResortField(text, "a", "snotelStationIds", ["415:CO:SNTL"]);
    const parsed = JSON.parse(out);
    expect(parsed.resorts[0].snotelStationIds).toEqual(["415:CO:SNTL"]);
    expect(parsed.resorts[1].snotelStationIds).toEqual(["1:CO:SNTL"]);
    expect(out.replace(/,\n"snotelStationIds": \["415:CO:SNTL"\]/, "")).toBe(text);
  });

  it("replaces an existing field in place, ignoring brackets inside strings", () => {
    const grid = { gridId: "BOU", gridX: 1, gridY: 2, forecastZone: "COZ034", county: "COC117" };
    const out = setResortField(
      setResortField(text, "b", "snotelStationIds", ["2:CO:SNTL"]),
      "b",
      "nws",
      grid,
    );
    const parsed = JSON.parse(out);
    expect(parsed.resorts[1]).toMatchObject({
      name: "B [with] {brackets}",
      snotelStationIds: ["2:CO:SNTL"],
      nws: grid,
    });
    expect(parsed.resorts[0]).not.toHaveProperty("nws");
  });

  it("does not mistake a nested key for a resort field", () => {
    const out = setResortField(text, "a", "base", [9]);
    const parsed = JSON.parse(out);
    expect(parsed.resorts[0].base).toEqual([9]);
    expect(parsed.resorts[0].weatherPoints.base).toEqual([1, 2, 3]);
  });

  it("throws for an unknown slug", () => {
    expect(() => setResortField(text, "zzz", "nws", {})).toThrow("resort zzz not found");
  });

  it("keeps the real registry valid", () => {
    const path = fileURLToPath(import.meta.resolve("@firstchair/resorts/data/resorts.json"));
    const real = readFileSync(path, "utf8");
    const out = setResortField(real, "copper-mountain", "snotelStationIds", ["415:CO:SNTL"]);
    expect(() => RegistrySchema.parse(JSON.parse(out))).not.toThrow();
  });
});
