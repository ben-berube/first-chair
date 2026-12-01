import { describe, expect, it } from "vitest";
import {
  indexSkiAreas,
  matchResort,
  nameScore,
  nameTokens,
  sharedSkiAreas,
  tokenScore,
} from "./match.ts";
import { COPPER_CENTER, offset, resort, skiArea, square } from "./test-fixtures.ts";

const point = (east: number, north: number) => ({
  type: "Point" as const,
  coordinates: offset(COPPER_CENTER, east, north),
});

describe("name matching", () => {
  it("drops generic words, accents, and apostrophes", () => {
    expect(nameTokens("Devil's Head Ski Area")).toEqual(["devils", "head"]);
    expect(nameTokens("Megève Ski Area")).toEqual(["megeve"]);
    expect(nameTokens("Mont Tremblant Resort, Station Mont Tremblant")).toEqual(["tremblant"]);
    expect(nameTokens("Saint Moritz")).toEqual(["st", "moritz"]);
  });

  it("scores exact names highest and partial overlaps lower", () => {
    expect(nameScore("Copper Mountain", "Copper Mountain")).toBe(2);
    expect(nameScore("Aspen Mountain", "Aspen Highlands")).toBe(1.5);
    expect(nameScore("SilverStar Mountain Resort", "Silver Star Mountain Resort")).toBe(2);
    expect(nameScore("Copper Mountain", "Breckenridge Ski Resort")).toBe(0);
  });

  it("matches the English alias in a multilingual name", () => {
    expect(
      nameScore("Furano Ski Resort", "富良野スキー場, Furano ski resort, ふらのスキー場"),
    ).toBe(2);
  });

  it("treats near-identical long words as equal but not short shared prefixes", () => {
    expect(tokenScore(["cervino", "paradise"], ["breuil", "cervinia", "paradise"])).toBeGreaterThan(
      0,
    );
    expect(tokenScore(["snowbird"], ["snowbasin"])).toBe(0);
  });
});

describe("matchResort", () => {
  const copper = skiArea("copper", "Copper Mountain", square(COPPER_CENTER, 2), {
    wikidataID: "Q2362338",
    sources: [{ type: "openstreetmap", id: "way/531005986" }],
  });
  const breck = skiArea("breck", "Breckenridge Ski Resort", point(8, 0));
  const nordic = skiArea("nordic", null, point(1, 1), { activities: ["nordic"] });

  it("matches by name and records Wikidata and OSM ids", () => {
    const m = matchResort(
      resort("copper-mountain", "Copper Mountain", COPPER_CENTER),
      indexSkiAreas([copper, breck, nordic]),
    );
    expect(m.method).toBe("name");
    expect(m.areas).toEqual([
      {
        id: "copper",
        name: "Copper Mountain",
        wikidataId: "Q2362338",
        osmIds: ["way/531005986"],
        distanceKm: 0,
        reason: "name",
      },
    ]);
  });

  it("keeps only the best name when a neighbour shares a word", () => {
    const aspenMountain = skiArea("ajax", "Aspen Mountain", point(0, 0));
    const highlands = skiArea("highlands", "Aspen Highlands", point(-3.5, 0));
    const m = matchResort(
      resort("aspen-mountain", "Aspen Mountain", COPPER_CENTER),
      indexSkiAreas([aspenMountain, highlands]),
    );
    expect(m.areas.map((a) => a.id)).toEqual(["ajax"]);
  });

  it("keeps every ski area that ties on name, for resorts OpenSkiData splits in two", () => {
    const olympic = skiArea("olympic", "Palisades Tahoe Olympic Valley", point(1, 2));
    const alpine = skiArea("alpine", "Palisades Tahoe Alpine Meadows", point(-1, -2));
    const m = matchResort(
      resort("palisades-tahoe", "Palisades Tahoe", COPPER_CENTER),
      indexSkiAreas([olympic, alpine]),
    );
    expect(m.areas.map((a) => a.id).sort()).toEqual(["alpine", "olympic"]);
  });

  it("ignores name matches too far away", () => {
    const far = skiArea("far", "Copper Mountain", point(40, 0));
    const m = matchResort(
      resort("copper-mountain", "Copper Mountain", COPPER_CENTER),
      indexSkiAreas([far]),
    );
    expect(m.method).toBe("unmatched");
    expect(m.nearest[0]).toMatchObject({ id: "far" });
  });

  it("ignores ski areas with no runs, such as a lone funicular", () => {
    const funicular = skiArea("muottas", "Muottas Muragl (St Moritz, Engadin)", point(3, 0), {
      runs: 0,
    });
    const corviglia = skiArea("corviglia", "Corviglia", point(0.4, 0));
    const m = matchResort(
      resort("st-moritz", "St. Moritz", COPPER_CENTER),
      indexSkiAreas([funicular, corviglia]),
    );
    expect(m.method).toBe("anchor");
    expect(m.areas).toMatchObject([{ id: "corviglia", reason: "nearby" }]);
  });

  it("falls back to polygons containing a resort point when names differ", () => {
    const kitz = skiArea("kitzski", "KitzSki", square(offset(COPPER_CENTER, 3, 0), 3.5));
    const m = matchResort(resort("kitzbuhel", "Kitzbühel", COPPER_CENTER), indexSkiAreas([kitz]));
    expect(m).toMatchObject({ method: "anchor", areas: [{ id: "kitzski", reason: "inside" }] });
  });

  it("adds polygons containing a resort point to a name match", () => {
    const megeve = skiArea("megeve", "Megève", point(1, 0));
    const evasion = skiArea("evasion", "Evasion Mont Blanc", square(COPPER_CENTER, 4));
    const m = matchResort(
      resort("megeve", "Megève Ski Area", COPPER_CENTER),
      indexSkiAreas([megeve, evasion]),
    );
    expect(m.areas.map((a) => [a.id, a.reason])).toEqual([
      ["megeve", "name"],
      ["evasion", "inside"],
    ]);
  });

  it("prefers ids already in the registry over names", () => {
    const bear = skiArea("bear", "Bear Mountain", point(1, 0), {
      sources: [{ type: "openstreetmap", id: "relation/4642684" }],
    });
    const summit = skiArea("summit", "Snow Summit", point(-1, 0), {
      sources: [{ type: "openstreetmap", id: "relation/4642556" }],
    });
    const areas = indexSkiAreas([bear, summit]);
    const bigBear = resort("big-bear-mountain-resort", "Big Bear Mountain Resort", COPPER_CENTER, {
      skiAreaIds: [],
      osmIds: ["relation/4642684", "relation/4642556"],
    });
    expect(matchResort(bigBear, areas)).toMatchObject({ method: "registry-id" });
    expect(
      matchResort(bigBear, areas)
        .areas.map((a) => a.id)
        .sort(),
    ).toEqual(["bear", "summit"]);
    expect(matchResort(bigBear, areas, { rematch: true }).areas.map((a) => a.id)).toEqual(["bear"]);
  });

  it("matches a pinned skiAreaId or Wikidata id", () => {
    const area = skiArea("abc", "Something Else", point(2, 0), { wikidataID: "Q1" });
    const areas = indexSkiAreas([area]);
    expect(
      matchResort(resort("x", "X", COPPER_CENTER, { skiAreaIds: ["abc"] }), areas).areas,
    ).toMatchObject([{ reason: "pinned" }]);
    expect(
      matchResort(resort("x", "X", COPPER_CENTER, { skiAreaIds: [], wikidataId: "Q1" }), areas)
        .areas,
    ).toMatchObject([{ reason: "wikidata" }]);
  });
});

describe("sharedSkiAreas", () => {
  it("lists ski areas claimed by more than one resort", () => {
    const area = { id: "zc", name: null, osmIds: [], distanceKm: 0, reason: "name" as const };
    const shared = sharedSkiAreas([
      { slug: "zermatt", method: "name", areas: [area], nearest: [] },
      { slug: "cervinia", method: "name", areas: [area], nearest: [] },
      { slug: "pila", method: "unmatched", areas: [], nearest: [] },
    ]);
    expect([...shared]).toEqual([["zc", ["zermatt", "cervinia"]]]);
  });
});
