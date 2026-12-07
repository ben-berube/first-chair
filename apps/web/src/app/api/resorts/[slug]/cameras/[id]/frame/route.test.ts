import { afterEach, describe, expect, it, vi } from "vitest";

import { GET } from "./route";

const call = (slug: string, id: string) =>
  GET(new Request(`http://localhost/api/resorts/${slug}/cameras/${id}/frame?t=1`), {
    params: Promise.resolve({ slug, id }),
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("GET /api/resorts/[slug]/cameras/[id]/frame", () => {
  it("fetches a registry still from its host and passes it on", async () => {
    const upstream = vi.fn<typeof fetch>(
      async () =>
        new Response(new Uint8Array([0xff, 0xd8]), {
          headers: {
            "content-type": "image/jpeg",
            "last-modified": "Tue, 01 Dec 2026 16:58:00 GMT",
          },
        }),
    );
    vi.stubGlobal("fetch", upstream);
    const res = await call("copper-mountain", "copper-mountain-union-peak");
    expect(res.status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(String(upstream.mock.calls[0]![0])).toMatch(/^https:\/\//);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect(res.headers.get("x-frame-time")).toBe("2026-12-01T16:58:00.000Z");
  });

  it("is not an open proxy: unknown resorts and cameras are 404 without a fetch", async () => {
    const upstream = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", upstream);
    expect((await call("not-a-resort", "copper-mountain-union-peak")).status).toBe(404);
    expect((await call("copper-mountain", "https://evil.example/x.jpg")).status).toBe(404);
    expect((await call("winter-park", "copper-mountain-union-peak")).status).toBe(404);
    expect(upstream).not.toHaveBeenCalled();
  });
});
