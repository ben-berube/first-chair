import type { Camera } from "@firstchair/adapters";
import { describe, expect, it, vi } from "vitest";

import { FRAME_TIME_HEADER } from "./frame-refresher";
import { fetchCameraFrame, FRAME_MAX_BYTES, frameResponse } from "./proxy";

const still: Camera = {
  id: "copper-mountain-union-peak",
  resortSlug: "copper-mountain",
  name: "Union Peak",
  kind: "jpeg",
  url: "https://img.hdrelay.com/frames/union.jpg",
  position: [-106.17495, 39.46833, 3749],
  bearing: 25,
  fov: 70,
  refreshSeconds: 300,
  attribution: "© Copper Mountain Resort",
  attributionUrl: "https://www.coppercolorado.com/the-mountain/webcams/",
};

const NOW = new Date("2026-12-01T17:00:00Z");
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);

const answer = (body: BodyInit | null, init: ResponseInit = {}) =>
  vi.fn<typeof fetch>(async () => new Response(body, init));

describe("fetchCameraFrame", () => {
  it("only fetches registry cameras that have a still", async () => {
    const fetchImpl = answer(JPEG);
    expect(await fetchCameraFrame(undefined, fetchImpl)).toEqual({
      ok: false,
      status: 404,
      error: "unknown camera",
    });
    expect(await fetchCameraFrame({ ...still, kind: "hls" }, fetchImpl)).toMatchObject({
      status: 404,
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns the still with the host's Last-Modified as its capture time", async () => {
    const fetchImpl = answer(JPEG, {
      headers: {
        "content-type": "image/jpeg; charset=binary",
        "last-modified": "Tue, 01 Dec 2026 16:58:00 GMT",
      },
    });
    const result = await fetchCameraFrame(still, fetchImpl, () => NOW);
    expect(fetchImpl).toHaveBeenCalledWith(still.url, expect.objectContaining({ cache: "no-store" }));
    expect(result).toEqual({
      ok: true,
      body: JPEG,
      contentType: "image/jpeg",
      frameTime: new Date("2026-12-01T16:58:00Z"),
    });
  });

  it("stamps the fetch time when the host sends no Last-Modified", async () => {
    const result = await fetchCameraFrame(
      still,
      answer(JPEG, { headers: { "content-type": "image/jpeg" } }),
      () => NOW,
    );
    expect(result).toMatchObject({ ok: true, frameTime: NOW });
  });

  it("answers 502 when the host is down, errors, or sends something other than an image", async () => {
    const down = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    expect(await fetchCameraFrame(still, down)).toMatchObject({
      status: 502,
      error: "camera host unreachable",
    });
    expect(await fetchCameraFrame(still, answer("nope", { status: 503 }))).toMatchObject({
      status: 502,
      error: "camera host answered 503",
    });
    expect(
      await fetchCameraFrame(
        still,
        answer("<html>", { headers: { "content-type": "text/html" } }),
      ),
    ).toMatchObject({ status: 502, error: "camera host didn't send an image" });
  });

  it("refuses a body over the size cap, declared or streamed", async () => {
    const declared = answer(JPEG, {
      headers: { "content-type": "image/jpeg", "content-length": String(FRAME_MAX_BYTES + 1) },
    });
    expect(await fetchCameraFrame(still, declared)).toMatchObject({ error: "frame too large" });

    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += chunk.byteLength;
        controller.enqueue(chunk);
      },
    });
    const streamed = answer(endless, { headers: { "content-type": "image/jpeg" } });
    expect(await fetchCameraFrame(still, streamed)).toMatchObject({ error: "frame too large" });
    expect(sent).toBeLessThanOrEqual(FRAME_MAX_BYTES + 2 * chunk.byteLength);
  });
});

describe("frameResponse", () => {
  it("serves the still for one refresh interval, with its capture time", async () => {
    const res = frameResponse(
      { ok: true, body: JPEG, contentType: "image/jpeg", frameTime: NOW },
      still,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("cache-control")).toBe(
      "public, max-age=300, s-maxage=300, stale-while-revalidate=300",
    );
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get(FRAME_TIME_HEADER)).toBe("2026-12-01T17:00:00.000Z");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(JPEG);
  });

  it("never caches an error", async () => {
    const res = frameResponse({ ok: false, status: 502, error: "camera host unreachable" }, still);
    expect(res.status).toBe(502);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: "camera host unreachable" });
  });
});
