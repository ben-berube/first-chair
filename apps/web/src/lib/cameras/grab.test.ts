import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import type { ArchivedCamera } from "@firstchair/adapters/cameras";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hlsGrabber, isJpeg, jpegGrabber, jpegSize, sha256Hex } from "./grab";
import { syntheticFrame } from "./synthetic-frame";

const asset = (name: string) =>
  readFileSync(new URL(`../../../e2e/assets/cameras/${name}`, import.meta.url));

const camera = (kind: "jpeg" | "hls", url: string): ArchivedCamera => ({
  id: "copper-mountain-test",
  resortSlug: "copper-mountain",
  name: "Test",
  kind,
  url,
  position: [-106.17495, 39.46833, 3749],
  ...(kind === "jpeg" ? { refreshSeconds: 300 } : {}),
  attribution: "© Copper Mountain Resort",
  attributionUrl: "https://www.coppercolorado.com/the-mountain/webcams/",
  archive: true,
});

describe("jpeg helpers", () => {
  it("reads a JPEG's size from its start-of-frame marker", () => {
    const frame = syntheticFrame({
      at: new Date("2026-12-01T19:00:00Z"),
      lat: 39.47,
      lng: -106.17,
      timeZone: "America/Denver",
      width: 320,
      height: 180,
    });
    expect(isJpeg(frame)).toBe(true);
    expect(jpegSize(frame)).toEqual({ width: 320, height: 180 });
    expect(jpegSize(asset("frame.jpg"))).not.toBeNull();
    expect(jpegSize(new TextEncoder().encode("<html>"))).toBeNull();
  });

  it("hashes bytes to hex SHA-256", () => {
    expect(sha256Hex(new TextEncoder().encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});

describe("jpegGrabber", () => {
  it("returns the still and the host's Last-Modified", async () => {
    const body = asset("frame.jpg");
    const grab = jpegGrabber(
      async () =>
        new Response(body, {
          headers: {
            "content-type": "image/jpeg",
            "last-modified": "Tue, 01 Dec 2026 16:58:00 GMT",
          },
        }),
    );
    const frame = await grab(camera("jpeg", "https://cams.example.com/a.jpg"));
    expect(frame.body.byteLength).toBe(body.byteLength);
    expect(frame.frameTime?.toISOString()).toBe("2026-12-01T16:58:00.000Z");
  });

  it("has no frame time without Last-Modified, and throws on a failed fetch", async () => {
    const ok = jpegGrabber(
      async () => new Response(asset("frame.jpg"), { headers: { "content-type": "image/jpeg" } }),
    );
    expect((await ok(camera("jpeg", "https://cams.example.com/a.jpg"))).frameTime).toBeNull();
    const down = jpegGrabber(async () => new Response("no", { status: 503 }));
    await expect(down(camera("jpeg", "https://cams.example.com/a.jpg"))).rejects.toThrow(
      "camera host answered 503",
    );
  });
});

const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0;

describe.skipIf(!hasFfmpeg)("hlsGrabber (ffmpeg)", () => {
  let server: Server;
  let origin: string;

  beforeAll(async () => {
    server = createServer((req, res) => {
      const file = req.url?.replace(/^\/hls\//, "") ?? "";
      if (!["stream.m3u8", "init.mp4", "segment0.m4s"].includes(file)) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200).end(asset(file));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

  it("decodes one frame from the stream into a JPEG", async () => {
    const grab = hlsGrabber({ protocols: "http,tcp" });
    const frame = await grab(camera("hls", `${origin}/hls/stream.m3u8`));
    expect(isJpeg(frame.body)).toBe(true);
    expect(jpegSize(frame.body)?.width).toBeGreaterThan(0);
    expect(frame.frameTime).toBeNull();
  });

  it("fails on a stream that isn't there", async () => {
    const grab = hlsGrabber({ protocols: "http,tcp", timeoutMs: 5000 });
    await expect(grab(camera("hls", `${origin}/hls/missing.m3u8`))).rejects.toThrow(/ffmpeg/);
  });

  it("refuses protocols outside the allowlist", async () => {
    const grab = hlsGrabber();
    await expect(grab(camera("hls", `${origin}/hls/stream.m3u8`))).rejects.toThrow(/ffmpeg/);
  });
});
