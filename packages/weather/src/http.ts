export const WEATHER_USER_AGENT =
  "FirstChair/0.1 (+https://github.com/ben-berube/first-chair; weather ingest)";

export const DEFAULT_TIMEOUT_MS = 15_000;
export const DEFAULT_MAX_RETRIES = 3;
export const DEFAULT_BASE_DELAY_MS = 1_000;
/** Longest Retry-After we honor before giving up on the request. */
export const MAX_RETRY_AFTER_MS = 60_000;

export class WeatherHttpError extends Error {
  readonly url: string;
  readonly status: number;

  constructor(url: string, status: number, detail: string) {
    super(`GET ${url} -> ${status}${detail ? ` ${detail}` : ""}`);
    this.name = "WeatherHttpError";
    this.url = url;
    this.status = status;
  }
}

export type WeatherHttpOptions = {
  fetch?: typeof fetch;
  /** Appended to the User-Agent, e.g. an email. NWS asks for a way to reach the operator. */
  contact?: string;
  timeoutMs?: number;
  maxRetries?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
};

export type WeatherHttp = {
  getJson<T = unknown>(url: string, options?: { accept?: string }): Promise<T>;
};

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function retryAfterMs(header: string | null, now: number): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const at = Date.parse(header);
  return Number.isNaN(at) ? null : Math.max(0, at - now);
}

/** First 200 characters of an error body, preferring Open-Meteo's `reason` and NWS's `detail`. */
function errorDetail(body: string): string {
  try {
    const parsed = JSON.parse(body) as { reason?: unknown; detail?: unknown };
    const message = parsed.reason ?? parsed.detail;
    if (typeof message === "string") return message.slice(0, 200);
  } catch {
    // Not JSON; fall through to the raw text.
  }
  return body.replace(/\s+/g, " ").trim().slice(0, 200);
}

/**
 * JSON GET with a descriptive User-Agent and a per-attempt timeout. 429 and 5xx responses, network
 * errors, and timeouts are retried with exponential backoff (1 s, 2 s, 4 s by default); a 429's
 * Retry-After wins when it is longer, and one over a minute fails the request instead of stalling
 * the cron run. Other 4xx responses fail at once.
 */
export function createWeatherHttp(options: WeatherHttpOptions = {}): WeatherHttp {
  const fetchImpl = options.fetch ?? globalThis.fetch;
  const userAgent = options.contact
    ? `${WEATHER_USER_AGENT.slice(0, -1)}; ${options.contact})`
    : WEATHER_USER_AGENT;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
  const baseDelayMs = options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS;
  const sleep = options.sleep ?? wait;

  async function getText(url: string, accept: string): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      const backoff = baseDelayMs * 2 ** attempt;
      let delay: number;
      try {
        const res = await fetchImpl(url, {
          headers: { "user-agent": userAgent, accept },
          signal: AbortSignal.timeout(timeoutMs),
        });
        const body = await res.text();
        if (res.ok) return body;
        const error = new WeatherHttpError(url, res.status, errorDetail(body));
        if (res.status !== 429 && res.status < 500) throw error;
        if (attempt >= maxRetries) throw error;
        const retryAfter = retryAfterMs(res.headers.get("retry-after"), Date.now());
        if (retryAfter !== null && retryAfter > MAX_RETRY_AFTER_MS) throw error;
        delay = Math.max(backoff, retryAfter ?? 0);
      } catch (err) {
        if (err instanceof WeatherHttpError) throw err;
        if (attempt >= maxRetries) {
          const cause = err instanceof Error ? (err.cause ?? err) : err;
          const reason = cause instanceof Error ? cause.message : String(cause);
          throw new Error(`GET ${url} failed: ${reason}`, { cause: err });
        }
        delay = backoff;
      }
      await sleep(delay);
    }
  }

  async function getJson<T>(url: string, { accept = "application/json" } = {}): Promise<T> {
    const body = await getText(url, accept);
    try {
      return JSON.parse(body) as T;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`GET ${url} returned invalid JSON: ${reason}`);
    }
  }

  return { getJson };
}
