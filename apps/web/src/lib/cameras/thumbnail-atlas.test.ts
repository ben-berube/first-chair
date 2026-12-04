import { describe, expect, it } from "vitest";

import { atlasLayout, CARD, SLOT_HEIGHT } from "./thumbnail-atlas";

describe("atlasLayout", () => {
  const ids = ["a", "b", "c", "d", "e", "f", "g"];
  const { width, height, mapping } = atlasLayout(ids);

  it("gives every camera its own slot inside the atlas", () => {
    const slots = ids.map((id) => mapping[id]!);
    for (const s of slots) {
      expect(s.x + s.width).toBeLessThanOrEqual(width);
      expect(s.y + s.height).toBeLessThanOrEqual(height);
    }
    for (let i = 0; i < slots.length; i++) {
      for (let j = i + 1; j < slots.length; j++) {
        const [p, q] = [slots[i]!, slots[j]!];
        const apart =
          p.x + p.width <= q.x ||
          q.x + q.width <= p.x ||
          p.y + p.height <= q.y ||
          q.y + q.height <= p.y;
        expect(apart).toBe(true);
      }
    }
  });

  it("stands each card on its tail's tip, in full color", () => {
    for (const id of ids) {
      expect(mapping[id]).toMatchObject({
        width: CARD.width,
        height: SLOT_HEIGHT,
        anchorY: SLOT_HEIGHT,
        mask: false,
      });
    }
  });

  it("is a fixed size for a resort, so refreshes never grow it", () => {
    expect(atlasLayout(ids)).toEqual({ width, height, mapping });
    expect(atlasLayout([]).height).toBe(SLOT_HEIGHT);
  });
});
