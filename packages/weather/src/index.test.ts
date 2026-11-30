import { describe, expect, it } from "vitest";
import { PACKAGE_NAME } from "./index";

describe("@firstchair/weather", () => {
  it("exports its package name", () => {
    expect(PACKAGE_NAME).toBe("@firstchair/weather");
  });
});
