import { describe, expect, it } from "vitest";
import { SITE_NAME } from "@/lib/site";
import { cn } from "@/lib/utils";

describe("web smoke", () => {
  it("names the site FirstChair", () => {
    expect(SITE_NAME).toBe("FirstChair");
  });

  it("merges conflicting Tailwind classes", () => {
    expect(cn("px-2 text-sm", "px-4")).toBe("text-sm px-4");
  });
});
