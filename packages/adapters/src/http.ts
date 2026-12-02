export const USER_AGENT =
  "FirstChair/0.1 (+https://github.com/ben-berube/first-chair; reads public lift and trail status)";

export const DEFAULT_TIMEOUT_MS = 10_000;
export const DEFAULT_RETRY_DELAY_MS = 500;
export const DEFAULT_MAX_CACHE_ENTRIES = 200;

export class HttpError extends Error {
  readonly url: string;
  readonly status: number;

  constructor(url: string, status: number, statusText: string) {
    super(`GET ${url} -> ${status}${statusText ? ` ${statusText}` : ""}`);
    this.name = "HttpError";
    this.url = url;
    this.status = status;
  }
}

export class HttpTimeoutError extends Error {
  readonly url: string;
  readonly timeoutMs: number;

  constructor(url: string, timeoutMs: number) {
    super(`GET ${url} timed out after ${timeoutMs} ms`);
    this.name = "HttpTimeoutError";
    this.url = url;
    this.timeoutMs = timeoutMs;
  }
}

export type HttpClientOptions = {
  fetch?: typeof fetch;
  userAgent?: string;
  /** Per attempt, including reading the body. */
  timeoutMs?: number;
  retryDelayMs?: number;
  /** Responses with an ETag or Last-Modified are kept for conditional requests. 0 turns the cache off. */
  maxCacheEntries?: number;
  sleep?: (ms: number) => Promise<void>;
};

export type RequestOptions = {
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
};

export type HttpClient = {
  fetchText(url: string, options?: RequestOptions): Promise<string>;
  fetchJson<T = unknown>(url: string, options?: RequestOptions): Promise<T>;
  fetchHtml(url: string, options?: RequestOptions): Promise<string>;
  clearCache(): void;
};

type CacheEntry = { etag: string | null; lastModified: string | null; body: string };

const JSON_ACCEPT = "application/json, text/plain;q=0.9, */*;q=0.1";
const HTML_ACCEPT = "text/html, application/xhtml+xml;q=0.9, */*;q=0.1";
const TEXT_ACCEPT = "*/*";

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * GET with a descriptive User-Agent, a per-attempt timeout, one retry on network errors, timeouts,
 * and 5xx responses, and an in-memory ETag / Last-Modified cache that turns a 304 into the body we
 * already have. 4xx responses are not retried. The cache lives as long as the client, which on
 * Vercel means as long as the warm function instance.
 */
export function createHttpClient(options: HttpClientOptions = {}): HttpClient {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const userAgent = options.userAgent ?? USER_AGENT;
  const defaultTimeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
  const maxEntries = options.maxCacheEntries ?? DEFAULT_MAX_CACHE_ENTRIES;
  const sleep = options.sleep ?? wait;
  const cache = new Map<string, CacheEntry>();

  function remember(key: string, entry: CacheEntry) {
    if (maxEntries <= 0) return;
    cache.delete(key);
    cache.set(key, entry);
    while (cache.size > maxEntries) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
  }

  async function attempt(url: string, accept: string, request: RequestOptions): Promise<string> {
    const key = `${accept} ${url}`;
    const cached = cache.get(key);
    const headers = new Headers(request.headers);
    headers.set("user-agent", userAgent);
    if (!headers.has("accept")) headers.set("accept", accept);
    if (cached?.etag) headers.set("if-none-match", cached.etag);
    if (cached?.lastModified) headers.set("if-modified-since", cached.lastModified);

    const timeoutMs = request.timeoutMs ?? defaultTimeout;
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = request.signal ? AbortSignal.any([request.signal, timeout]) : timeout;

    try {
      const res = await fetchImpl(url, { headers, signal, redirect: "follow" });
      if (res.status === 304 && cached) {
        remember(key, cached);
        return cached.body;
      }
      if (!res.ok) throw new HttpError(url, res.status, res.statusText);
      const body = await res.text();
      const etag = res.headers.get("etag");
      const lastModified = res.headers.get("last-modified");
      if (etag || lastModified) remember(key, { etag, lastModified, body });
      else cache.delete(key);
      return body;
    } catch (err) {
      if (timeout.aborted && !request.signal?.aborted) throw new HttpTimeoutError(url, timeoutMs);
      throw err;
    }
  }

  function isRetryable(err: unknown, request: RequestOptions): boolean {
    if (request.signal?.aborted) return false;
    if (err instanceof HttpError) return err.status >= 500;
    return true;
  }

  async function get(url: string, accept: string, request: RequestOptions = {}) {
    try {
      return await attempt(url, accept, request);
    } catch (err) {
      if (!isRetryable(err, request)) throw err;
      await sleep(retryDelayMs);
      return attempt(url, accept, request);
    }
  }

  return {
    fetchText: (url, request) => get(url, TEXT_ACCEPT, request),
    fetchHtml: (url, request) => get(url, HTML_ACCEPT, request),
    async fetchJson<T = unknown>(url: string, request?: RequestOptions): Promise<T> {
      const body = await get(url, JSON_ACCEPT, request);
      try {
        return JSON.parse(body) as T;
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        throw new Error(`GET ${url} returned invalid JSON: ${reason}`);
      }
    },
    clearCache: () => cache.clear(),
  };
}

const defaultClient = createHttpClient();

export const fetchJson = defaultClient.fetchJson;
export const fetchHtml = defaultClient.fetchHtml;
export const fetchText = defaultClient.fetchText;
export { defaultClient as http };
