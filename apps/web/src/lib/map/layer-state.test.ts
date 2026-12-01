import { describe, expect, it } from "vitest";

import { parseSceneQuery, toggleLayer, writeSceneQuery } from "./layer-state";

describe("parseSceneQuery", () => {
  it("shows everything on a plain URL", () => {
    const q = parseSceneQuery("");
    expect(q.hidden.size).toBe(0);
    expect(q.selected).toBeNull();
  });

  it("reads hidden layers and the pinned feature, ignoring unknown keys", () => {
    const q = parseSceneQuery("?hide=black, lifts,bogus&feature=way/48031627");
    expect([...q.hidden]).toEqual(["black", "lifts"]);
    expect(q.selected).toBe("way/48031627");
  });
});

describe("writeSceneQuery", () => {
  it("writes layers in a stable order with readable commas and slashes", () => {
    expect(
      writeSceneQuery("", {
        hidden: new Set(["labels", "double-black", "green"]),
        selected: "way/1",
      }),
    ).toBe("?hide=green,double-black,labels&feature=way/1");
  });

  it("leaves other params alone and drops empty scene params", () => {
    expect(
      writeSceneQuery("?t=2026-12-01&hide=black&feature=way/1", {
        hidden: new Set(),
        selected: null,
      }),
    ).toBe("?t=2026-12-01");
    expect(writeSceneQuery("?hide=black", { hidden: new Set(), selected: null })).toBe("");
  });

  it("round-trips through parse", () => {
    const query = { hidden: new Set(["park", "lifts"] as const), selected: "relation/12" };
    const parsed = parseSceneQuery(writeSceneQuery("?x=1", query));
    expect(parsed.hidden).toEqual(new Set(["park", "lifts"]));
    expect(parsed.selected).toBe("relation/12");
  });
});

describe("toggleLayer", () => {
  it("flips one key without mutating the input", () => {
    const before = new Set(["black"] as const);
    expect(toggleLayer(before, "lifts")).toEqual(new Set(["black", "lifts"]));
    expect(toggleLayer(before, "black")).toEqual(new Set());
    expect(before).toEqual(new Set(["black"]));
  });
});
