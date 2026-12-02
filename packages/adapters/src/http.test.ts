import { describe, expect, it, vi } from "vitest";

import { createHttpClient, HttpError, HttpTimeoutError, USER_AGENT } from "./http.ts";

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;

function fakeFetch(...handlers: Handler[]) {
  const queue = [...handlers];
  return vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const next = queue.shift();
    if (!next) throw new Error("unexpected request");
    return next(String(input), init);
  });
}

const header = (init: RequestInit | undefined, name: string) =>
  new Headers(init?.headers).get(name);
const noSleep = async () => {};

describe("createHttpClient", () => {
  it("sends the descriptive User-Agent and parses JSON", async () => {
    const fetch = fakeFetch(() => Response.json({ lifts: 3 }));
    const http = createHttpClient({ fetch });
    await expect(http.fetchJson("https://example.com/a.json")).resolves.toEqual({ lifts: 3 });
    expect(header(fetch.mock.calls[0]?.[1], "user-agent")).toBe(USER_AGENT);
    expect(USER_AGENT).toMatch(
      /^FirstChair\/\S+ \(\+https:\/\/github\.com\/ben-berube\/first-chair/,
    );
    expect(header(fetch.mock.calls[0]?.[1], "accept")).toMatch(/^application\/json/);
  });

  it("returns HTML as text with an HTML Accept header", async () => {
    const fetch = fakeFetch(() => new Response("<p>hi</p>"));
    const http = createHttpClient({ fetch });
    await expect(http.fetchHtml("https://example.com/")).resolves.toBe("<p>hi</p>");
    expect(header(fetch.mock.calls[0]?.[1], "accept")).toMatch(/^text\/html/);
  });

  it("retries once after a 5xx, then succeeds", async () => {
    const sleep = vi.fn(noSleep);
    const fetch = fakeFetch(
      () => new Response("down", { status: 503, statusText: "Service Unavailable" }),
      () => Response.json({ ok: true }),
    );
    const http = createHttpClient({ fetch, sleep, retryDelayMs: 250 });
    await expect(http.fetchJson("https://example.com/a.json")).resolves.toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(250);
  });

  it("retries once after a network error and gives up after the second failure", async () => {
    const fetch = fakeFetch(
      () => Promise.reject(new TypeError("fetch failed")),
      () => Promise.reject(new TypeError("fetch failed")),
    );
    const http = createHttpClient({ fetch, sleep: noSleep });
    await expect(http.fetchJson("https://example.com/a.json")).rejects.toThrow("fetch failed");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does not retry a 4xx", async () => {
    const fetch = fakeFetch(() => new Response("nope", { status: 404, statusText: "Not Found" }));
    const http = createHttpClient({ fetch, sleep: noSleep });
    const error = await http.fetchJson("https://example.com/a.json").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpError);
    expect((error as HttpError).status).toBe(404);
    expect((error as Error).message).toBe("GET https://example.com/a.json -> 404 Not Found");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("times out each attempt and retries once", async () => {
    const hang: Handler = (_, init) =>
      new Promise((_, reject) =>
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason)),
      );
    const fetch = fakeFetch(hang, hang);
    const http = createHttpClient({ fetch, sleep: noSleep, timeoutMs: 20 });
    const error = await http.fetchText("https://example.com/slow").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(HttpTimeoutError);
    expect((error as Error).message).toBe("GET https://example.com/slow timed out after 20 ms");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does not retry when the caller aborts", async () => {
    const controller = new AbortController();
    const fetch = fakeFetch(() => {
      controller.abort(new Error("scheduler gave up"));
      return Promise.reject(new Error("scheduler gave up"));
    });
    const http = createHttpClient({ fetch, sleep: noSleep });
    await expect(
      http.fetchText("https://example.com/", { signal: controller.signal }),
    ).rejects.toThrow("scheduler gave up");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("revalidates with If-None-Match and serves the cached body on 304", async () => {
    const fetch = fakeFetch(
      () =>
        new Response('{"v":1}', {
          headers: { etag: '"abc"', "last-modified": "Tue, 01 Dec 2026 16:00:00 GMT" },
        }),
      () => new Response(null, { status: 304 }),
    );
    const http = createHttpClient({ fetch });
    await expect(http.fetchJson("https://example.com/a.json")).resolves.toEqual({ v: 1 });
    await expect(http.fetchJson("https://example.com/a.json")).resolves.toEqual({ v: 1 });
    expect(header(fetch.mock.calls[0]?.[1], "if-none-match")).toBeNull();
    expect(header(fetch.mock.calls[1]?.[1], "if-none-match")).toBe('"abc"');
    expect(header(fetch.mock.calls[1]?.[1], "if-modified-since")).toBe(
      "Tue, 01 Dec 2026 16:00:00 GMT",
    );
  });

  it("replaces the cached body when the resource changes, and forgets it on clearCache", async () => {
    const fetch = fakeFetch(
      () => new Response("one", { headers: { etag: '"1"' } }),
      () => new Response("two", { headers: { etag: '"2"' } }),
      () => new Response("three"),
    );
    const http = createHttpClient({ fetch });
    await http.fetchText("https://example.com/x");
    await expect(http.fetchText("https://example.com/x")).resolves.toBe("two");
    expect(header(fetch.mock.calls[1]?.[1], "if-none-match")).toBe('"1"');
    http.clearCache();
    await http.fetchText("https://example.com/x");
    expect(header(fetch.mock.calls[2]?.[1], "if-none-match")).toBeNull();
  });

  it("evicts the least recently used entry past maxCacheEntries", async () => {
    const tagged = (body: string) => () => new Response(body, { headers: { etag: `"${body}"` } });
    const fetch = fakeFetch(tagged("a"), tagged("b"), tagged("a2"));
    const http = createHttpClient({ fetch, maxCacheEntries: 1 });
    await http.fetchText("https://example.com/a");
    await http.fetchText("https://example.com/b");
    await http.fetchText("https://example.com/a");
    expect(header(fetch.mock.calls[2]?.[1], "if-none-match")).toBeNull();
  });

  it("explains invalid JSON", async () => {
    const http = createHttpClient({ fetch: fakeFetch(() => new Response("<html>")) });
    await expect(http.fetchJson("https://example.com/a.json")).rejects.toThrow(
      /^GET https:\/\/example\.com\/a\.json returned invalid JSON: /,
    );
  });
});
