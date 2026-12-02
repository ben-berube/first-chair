import { describe, expect, it, vi } from "vitest";

import { createWeatherHttp, WEATHER_USER_AGENT, WeatherHttpError } from "./http.ts";

const respond = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });

function client(responses: (() => Response | Promise<Response>)[], contact?: string) {
  const sleeps: number[] = [];
  const fetch = vi.fn(async () => {
    const next = responses.shift();
    if (!next) throw new Error("no more responses");
    return next();
  });
  const http = createWeatherHttp({
    fetch: fetch as unknown as typeof globalThis.fetch,
    contact,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  return { http, fetch, sleeps };
}

describe("createWeatherHttp", () => {
  it("sends a descriptive User-Agent with the contact and the requested Accept", async () => {
    const { http, fetch } = client([() => respond(200, { ok: 1 })], "ops@example.com");
    await expect(
      http.getJson("https://x.test/a", { accept: "application/geo+json" }),
    ).resolves.toEqual({ ok: 1 });
    const headers = (fetch.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<
      string,
      string
    >;
    expect(headers["user-agent"]).toBe(
      "FirstChair/0.1 (+https://github.com/ben-berube/first-chair; weather ingest; ops@example.com)",
    );
    expect(headers.accept).toBe("application/geo+json");
    expect(WEATHER_USER_AGENT).toContain("github.com/ben-berube/first-chair");
  });

  it("backs off exponentially on 429 and honors a longer Retry-After", async () => {
    const { http, sleeps } = client([
      () => respond(429, { error: true, reason: "Too many concurrent requests" }),
      () => respond(429, "", { "retry-after": "5" }),
      () => respond(200, [1]),
    ]);
    await expect(http.getJson("https://x.test/a")).resolves.toEqual([1]);
    expect(sleeps).toEqual([1000, 5000]);
  });

  it("gives up after three retries and reports Open-Meteo's reason", async () => {
    const tooMany = () =>
      respond(429, { error: true, reason: "Minutely API request limit exceeded" });
    const { http, sleeps } = client([tooMany, tooMany, tooMany, tooMany]);
    const error = await http.getJson("https://x.test/a").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(WeatherHttpError);
    expect((error as WeatherHttpError).status).toBe(429);
    expect((error as Error).message).toContain("Minutely API request limit exceeded");
    expect(sleeps).toEqual([1000, 2000, 4000]);
  });

  it("fails at once on a Retry-After longer than a minute", async () => {
    const { http, sleeps } = client([() => respond(429, "", { "retry-after": "3600" })]);
    await expect(http.getJson("https://x.test/a")).rejects.toThrow("429");
    expect(sleeps).toEqual([]);
  });

  it("retries 5xx and network errors but not other 4xx", async () => {
    const flaky = client([
      () => respond(503, "unavailable"),
      () => Promise.reject(new TypeError("fetch failed")),
      () => respond(200, { ok: true }),
    ]);
    await expect(flaky.http.getJson("https://x.test/a")).resolves.toEqual({ ok: true });
    expect(flaky.sleeps).toEqual([1000, 2000]);

    const bad = client([
      () => respond(400, { error: true, reason: "Parameter elevation invalid" }),
    ]);
    await expect(bad.http.getJson("https://x.test/a")).rejects.toThrow(
      "GET https://x.test/a -> 400 Parameter elevation invalid",
    );
    expect(bad.fetch).toHaveBeenCalledTimes(1);
  });

  it("names the URL when the network never answers", async () => {
    const reset = () =>
      Promise.reject(new TypeError("fetch failed", { cause: new Error("ECONNRESET") }));
    const { http } = client([reset, reset, reset, reset]);
    await expect(http.getJson("https://api.weather.gov/points/1,2")).rejects.toThrow(
      "GET https://api.weather.gov/points/1,2 failed: ECONNRESET",
    );
  });

  it("rejects a body that is not JSON", async () => {
    const { http } = client([() => respond(200, "<html>")]);
    await expect(http.getJson("https://x.test/a")).rejects.toThrow("invalid JSON");
  });
});
