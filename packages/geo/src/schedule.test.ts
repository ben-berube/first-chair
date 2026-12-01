import { describe, expect, it } from "vitest";
import { decideIngest } from "./schedule.ts";

const now = new Date("2026-12-02T06:00:00Z");

describe("decideIngest", () => {
  it("short-circuits when the build is already published", () => {
    expect(decideIngest({ build: "B2", publishedBuild: "B2", now }).kind).toBe("up-to-date");
  });

  it("reuses a cached download instead of fetching again", () => {
    const d = decideIngest({
      build: "B2",
      publishedBuild: "B1",
      cachedBuild: "B2",
      lastDownloadAt: "2026-12-02T05:00:00Z",
      now,
    });
    expect(d.kind).toBe("use-cache");
  });

  it("downloads a new build once the last download is a day old", () => {
    const d = decideIngest({
      build: "B2",
      publishedBuild: "B1",
      cachedBuild: "B1",
      lastDownloadAt: "2026-12-01T06:05:00Z",
      now,
    });
    expect(d.kind).toBe("download");
  });

  it("waits when a different build was downloaded less than a day ago", () => {
    const d = decideIngest({
      build: "B3",
      publishedBuild: "B2",
      cachedBuild: "B2",
      lastDownloadAt: "2026-12-02T04:00:00Z",
      now,
    });
    expect(d).toMatchObject({ kind: "throttled", nextAllowedAt: "2026-12-03T00:00:00.000Z" });
  });

  it("lets --force reprocess but never download early", () => {
    expect(
      decideIngest({ build: "B2", publishedBuild: "B2", cachedBuild: "B2", now, force: true }).kind,
    ).toBe("use-cache");
    expect(
      decideIngest({
        build: "B2",
        publishedBuild: "B2",
        lastDownloadAt: "2026-12-02T05:00:00Z",
        now,
        force: true,
      }).kind,
    ).toBe("throttled");
  });

  it("downloads on a first run", () => {
    expect(decideIngest({ build: "B1", now }).kind).toBe("download");
  });
});
