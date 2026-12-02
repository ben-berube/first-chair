import { describe, expect, it } from "vitest";

import { parseSceneQuery, toggleLayer, writeSceneQuery, writeViewParam } from "./layer-state";

describe("parseSceneQuery", () => {
  it("shows everything on a plain URL", () => {
    const q = parseSceneQuery("");
    expect(q.hidden.size).toBe(0);
    expect(q.selected).toBeNull();
    expect(q.view).toBe("tactical");
  });

  it("reads hidden layers and the pinned feature, ignoring unknown keys", () => {
    const q = parseSceneQuery("?hide=black, lifts,bogus&feature=way/48031627");
    expect([...q.hidden]).toEqual(["black", "lifts"]);
    expect(q.selected).toBe("way/48031627");
  });

  it.each([
    ["?view=wireframe", "wireframe"],
    ["?view=alpine", "alpine"],
    ["?view=Tactical", "tactical"],
    ["?view=satellite", "tactical"],
  ])("reads the view mode from %s", (search, view) => {
    expect(parseSceneQuery(search).view).toBe(view);
  });
});

describe("writeSceneQuery", () => {
  it("writes layers in a stable order with readable commas and slashes", () => {
    expect(
      writeSceneQuery("", {
        hidden: new Set(["labels", "double-black", "green"]),
        selected: "way/1",
        view: "tactical",
      }),
    ).toBe("?hide=green,double-black,labels&feature=way/1");
  });

  it("leaves other params alone and drops empty scene params", () => {
    expect(
      writeSceneQuery("?t=2026-12-01&hide=black&feature=way/1&view=alpine", {
        hidden: new Set(),
        selected: null,
        view: "tactical",
      }),
    ).toBe("?t=2026-12-01");
    expect(
      writeSceneQuery("?hide=black", { hidden: new Set(), selected: null, view: "tactical" }),
    ).toBe("");
  });

  it("writes a non-default view mode", () => {
    expect(
      writeSceneQuery("?feature=way/1", {
        hidden: new Set(),
        selected: "way/1",
        view: "wireframe",
      }),
    ).toBe("?feature=way/1&view=wireframe");
  });

  it("round-trips through parse", () => {
    const query = {
      hidden: new Set(["park", "lifts"] as const),
      selected: "relation/12",
      view: "alpine" as const,
    };
    const parsed = parseSceneQuery(writeSceneQuery("?x=1", query));
    expect(parsed.hidden).toEqual(new Set(["park", "lifts"]));
    expect(parsed.selected).toBe("relation/12");
    expect(parsed.view).toBe("alpine");
  });
});

describe("writeViewParam", () => {
  it("sets only the view, and drops it for the default", () => {
    expect(writeViewParam("", "alpine")).toBe("?view=alpine");
    expect(writeViewParam("?hide=black&view=alpine", "tactical")).toBe("?hide=black");
    expect(writeViewParam("?hide=black,lifts", "wireframe")).toBe(
      "?hide=black,lifts&view=wireframe",
    );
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
