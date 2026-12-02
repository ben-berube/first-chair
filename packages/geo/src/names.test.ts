import { describe, expect, it } from "vitest";

import { nameKey, nameSimilarity, normalizeName, numberToWords, sameWord } from "./names.ts";

describe("normalizeName", () => {
  it.each([
    ["American Eagle Express Lift", "american eagle"],
    ["american eagle", "american eagle"],
    ["  Super Bee  ", "super bee"],
    ["Lift 6", "six"],
    ["Excelerator Chair", "excelerator"],
    ["Timberline Express Quad", "timberline"],
    ["Rendezvous Chairlift", "rendezvous"],
    ["T2", "t two"],
    ["Chair 12", "twelve"],
    ["Storm King Poma", "storm king"],
    ["Pika Place Carpet", "pika place"],
    ["Chickadee Conveyor", "chickadee"],
    ["Teewinot High Speed Quad", "teewinot"],
    ["Ramcharger 8 - High Speed", "ramcharger eight"],
    ["Sankt Johann — Gondel", "sankt johann gondel"],
    ["Pâquis", "paquis"],
    ["Sun & Moon", "sun and moon"],
    ["Andy's Encore", "andys encore"],
    ["Oh No (U)", "oh no upper"],
    ["Oh No (L)", "oh no lower"],
    ["4th Alley", "four alley"],
    ["Powderhorn II", "powderhorn two"],
    ["Hi-Lonesome Express", "high lonesome"],
    ["BC Lift Line", "bc liftline"],
    ["The Gondola", "gondola"],
    ["Express Lift", "express lift"],
  ])("%j -> %j", (input, expected) => {
    expect(normalizeName(input)).toBe(expected);
  });
});

describe("nameKey", () => {
  it("treats numerals and their words as the same name", () => {
    expect(nameKey("Lift 6")).toBe(nameKey("Six"));
    expect(nameKey("Chair 12")).toBe(nameKey("Twelve"));
  });

  it("ignores spacing inside a name", () => {
    expect(nameKey("Super Bee")).toBe(nameKey("SuperBee"));
    expect(nameKey("Black Jack")).toBe(nameKey("Blackjack"));
    expect(nameKey("Rugrat")).toBe(nameKey("Rug Rat"));
  });

  it("drops the kind of lift", () => {
    expect(nameKey("Excelerator Express")).toBe(nameKey("Excelerator"));
    expect(nameKey("American Eagle Express Lift")).toBe(nameKey("American Eagle"));
    expect(nameKey("Morningside")).toBe(nameKey("Morningside Lift"));
  });

  it("keeps names that differ by a real word apart", () => {
    expect(nameKey("Upper Parkway")).not.toBe(nameKey("Lower Parkway"));
    expect(nameKey("Two Whoops 1")).not.toBe(nameKey("Two Whoops 2"));
  });
});

describe("sameWord", () => {
  it("allows one typo in longer words only", () => {
    expect(sameWord("endeavour", "endeavor")).toBe(true);
    expect(sameWord("chisholm", "chisolm")).toBe(true);
    expect(sameWord("fork", "ford")).toBe(false);
    expect(sameWord("upper", "lower")).toBe(false);
  });
});

describe("nameSimilarity", () => {
  it("scores shared words, with generic ones counting half", () => {
    expect(nameSimilarity("Marvin Garden", "Marvin Gardens")).toBe(1);
    expect(nameSimilarity("Upper Chisholm Trail", "Chisolm Trail")).toBeCloseTo(0.86, 2);
    expect(nameSimilarity("Oh No (U)", "Oh No")).toBeCloseTo(0.89, 2);
  });

  it("is zero when only generic words are shared", () => {
    expect(nameSimilarity("Upper Fred", "Upper Jim")).toBe(0);
    expect(nameSimilarity("North Bowl", "North Glade")).toBe(0);
  });
});

describe("numberToWords", () => {
  it.each([
    [0, "zero"],
    [6, "six"],
    [13, "thirteen"],
    [40, "forty"],
    [42, "forty two"],
    [100, "one hundred"],
    [305, "three hundred five"],
    [2026, "two thousand twenty six"],
  ])("%i -> %j", (n, words) => {
    expect(numberToWords(n)).toBe(words);
  });
});
