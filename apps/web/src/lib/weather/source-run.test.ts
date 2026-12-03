import { describe, expect, it } from "vitest";

import { summarizeFailures } from "./source-run";

describe("summarizeFailures", () => {
  it("is empty when everything worked", () => {
    expect(summarizeFailures([{ slug: "a", error: null }])).toEqual({ failed: 0, error: null });
  });

  it("groups resorts that failed the same way", () => {
    expect(
      summarizeFailures([
        { slug: "a", error: "GET x -> 500" },
        { slug: "b", error: null },
        { slug: "c", error: "GET x -> 500" },
        { slug: "d", error: "write failed: boom" },
      ]),
    ).toEqual({ failed: 3, error: "3/4 failed: a, c: GET x -> 500; d: write failed: boom" });
  });

  it("caps the error at 1000 characters", () => {
    const { error } = summarizeFailures([{ slug: "a", error: "x".repeat(2000) }]);
    expect(error).toHaveLength(1000);
    expect(error?.endsWith("…")).toBe(true);
  });
});
