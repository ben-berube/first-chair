import { describe, expect, it } from "vitest";

import { facing, formatFrameTime, frameUrl, isMixedContent, refreshDelayMs } from "./frame";

describe("frameUrl", () => {
  const url = "https://img.hdrelay.com/frames/fb469125/default/last.jpg";

  it("changes once per refresh interval", () => {
    const t = Date.parse("2026-12-01T17:00:00Z");
    expect(frameUrl(url, t, 300)).toBe(frameUrl(url, t + 299_000, 300));
    expect(frameUrl(url, t, 300)).not.toBe(frameUrl(url, t + 300_000, 300));
    expect(frameUrl(url, t, 300)).toMatch(/^https:\/\/img\.hdrelay\.com\/frames\/.+\?_fc=\d+$/);
  });

  it("keeps the URL's own query", () => {
    expect(frameUrl("https://manage.hdrelay.com/snapshot/59703a85?size=800x450", 0, 60)).toBe(
      "https://manage.hdrelay.com/snapshot/59703a85?size=800x450&_fc=0",
    );
  });
});

describe("refreshDelayMs", () => {
  it("uses the registry's interval, five minutes without one, and never under 30 seconds", () => {
    expect(refreshDelayMs(120)).toBe(120_000);
    expect(refreshDelayMs(undefined)).toBe(300_000);
    expect(refreshDelayMs(5)).toBe(30_000);
  });
});

describe("isMixedContent", () => {
  it("flags http on an https page only", () => {
    expect(isMixedContent("http://cam.example.com/a.jpg", "https:")).toBe(true);
    expect(isMixedContent("https://cam.example.com/a.jpg", "https:")).toBe(false);
    expect(isMixedContent("http://cam.example.com/a.jpg", "http:")).toBe(false);
  });
});

describe("formatFrameTime and facing", () => {
  it("reads in the resort's time zone", () => {
    expect(formatFrameTime(Date.parse("2026-12-01T17:42:00Z"), "America/Denver")).toBe("10:42 AM");
  });

  it("names the compass point", () => {
    expect(facing(0)).toBe("facing N");
    expect(facing(25)).toBe("facing NE");
    expect(facing(182)).toBe("facing S");
    expect(facing(350)).toBe("facing N");
  });
});
