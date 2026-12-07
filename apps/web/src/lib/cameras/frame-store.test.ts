import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { frameStoreFromEnv, localFrameStore } from "./frame-store";

describe("localFrameStore", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "frames-"));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it("puts, gets, and deletes frames under their pathname", async () => {
    const store = localFrameStore(dir);
    const pathname = "cams/copper-mountain/copper-mountain-union-peak/20261201T170000Z.jpg";
    const url = await store.put(pathname, new Uint8Array([0xff, 0xd8, 0xff, 1]));
    expect(url).toBe(`local:${pathname}`);
    expect(await store.get(pathname)).toEqual({ body: new Uint8Array([0xff, 0xd8, 0xff, 1]) });
    await store.del([url, "https://elsewhere.example/x.jpg"]);
    expect(await store.get(pathname)).toBeNull();
    expect(await readdir(join(dir, "cams/copper-mountain/copper-mountain-union-peak"))).toEqual([]);
  });

  it("refuses a pathname that climbs out of the directory", async () => {
    await expect(localFrameStore(dir).put("../outside.jpg", new Uint8Array(1))).rejects.toThrow(
      /escapes the store/,
    );
  });
});

describe("frameStoreFromEnv", () => {
  it("uses the private Blob store when its token is set", () => {
    expect(frameStoreFromEnv({ CAMS_BLOB_READ_WRITE_TOKEN: "vercel_blob_rw_x" })?.kind).toBe(
      "vercel-blob",
    );
  });

  it("falls back to a local directory, but not on Vercel or a GitHub runner", () => {
    expect(frameStoreFromEnv({})?.kind).toBe("local");
    expect(frameStoreFromEnv({ VERCEL: "1" })).toBeNull();
    expect(frameStoreFromEnv({ GITHUB_ACTIONS: "true" })).toBeNull();
  });
});
