import { describe, expect, it } from "vitest";
import { PACKAGE_NAME } from "./index";

describe("@firstchair/planner", () => {
  it("exports its package name", () => {
    expect(PACKAGE_NAME).toBe("@firstchair/planner");
  });
});
