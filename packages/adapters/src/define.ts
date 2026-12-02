import { z } from "zod";

import { loadHtml, type CheerioAPI } from "./html.ts";
import type { RequestOptions } from "./http.ts";
import {
  CameraSchema,
  StatusResultSchema,
  type Camera,
  type LiftStatus,
  type SnowReport,
  type StatusResult,
  type TrailStatus,
} from "./schema.ts";

/** `live` adapters fetch real data; `none` is the placeholder for resorts nobody has wired yet. */
export type Coverage = "live" | "none";

export type AdapterContext = {
  /** Fetch time. Items without their own `observedAt` are stamped with it. */
  now: () => Date;
  fetchJson: <T = unknown>(url: string, options?: RequestOptions) => Promise<T>;
  fetchHtml: (url: string, options?: RequestOptions) => Promise<string>;
  /** Aborted when the scheduler gives up on this adapter. Pass it to any fetch you make yourself. */
  signal?: AbortSignal;
};

/**
 * The upstream request a source adapter makes: one URL, or several JSON URLs fetched in parallel
 * and handed to `parse` as one object keyed by name. `pnpm adapters:record` saves the raw responses.
 */
export type AdapterSource =
  | { url: string; format: "json" | "html" }
  | { urls: Readonly<Record<string, string>>; format: "json" };

const copySource = (source: AdapterSource): AdapterSource =>
  "urls" in source ? { ...source, urls: { ...source.urls } } : { ...source };

/** Every URL a source requests, keyed by name. A single-URL source is named `body`. */
export function sourceUrls(source: AdapterSource): Record<string, string> {
  return "urls" in source ? { ...source.urls } : { body: source.url };
}

export interface ResortAdapter {
  readonly slug: string;
  readonly coverage: Coverage;
  readonly source?: AdapterSource;
  /** Resolves to validated, normalized status, or rejects. Never returns partially valid data. */
  fetchStatus(ctx: AdapterContext): Promise<StatusResult>;
  fetchCameras?(ctx: AdapterContext): Promise<Camera[]>;
}

type Timestamp = string | Date;
type Parsed<T> = Omit<T, "resortSlug" | "observedAt"> & { observedAt?: Timestamp };

export type ParsedLift = Parsed<LiftStatus>;
export type ParsedTrail = Parsed<TrailStatus>;
export type ParsedSnowReport = Parsed<SnowReport>;

/**
 * What an adapter's `parse` returns. `resortSlug` is filled in from the adapter. `observedAt` falls
 * back from the item, to the result, to the fetch time: set it only from a feed timestamp that
 * means "true as of", such as a report's generation time.
 */
export type ParsedStatus = {
  observedAt?: Timestamp;
  lifts: ParsedLift[];
  trails: ParsedTrail[];
  snow?: ParsedSnowReport | null;
};

type MaybePromise<T> = T | Promise<T>;

type BaseDefinition = {
  slug: string;
  fetchCameras?(ctx: AdapterContext): MaybePromise<Camera[]>;
};

export type JsonAdapterDefinition<T> = BaseDefinition & {
  source: { url: string; format: "json" };
  /** Optional Zod schema for the upstream body. A mismatch fails with the path of the bad field. */
  schema?: z.ZodType<T>;
  parse(body: T, ctx: AdapterContext): MaybePromise<ParsedStatus>;
};

/** For feeds split across several JSON endpoints, such as lifts and trails in one and snow in another. */
export type MultiJsonAdapterDefinition<T> = BaseDefinition & {
  source: { urls: Readonly<Record<string, string>>; format: "json" };
  /** Optional Zod schema for the object of bodies keyed by the names in `source.urls`. */
  schema?: z.ZodType<T>;
  parse(bodies: T, ctx: AdapterContext): MaybePromise<ParsedStatus>;
};

export type HtmlAdapterDefinition = BaseDefinition & {
  source: { url: string; format: "html" };
  parse($: CheerioAPI, ctx: AdapterContext): MaybePromise<ParsedStatus>;
};

/** For feeds that need requests a `source` can't describe. These don't get `pnpm adapters:record`. */
export type CustomAdapterDefinition = BaseDefinition & {
  source?: undefined;
  fetchStatus(ctx: AdapterContext): MaybePromise<ParsedStatus>;
};

type AdapterDefinition =
  | JsonAdapterDefinition<unknown>
  | MultiJsonAdapterDefinition<unknown>
  | HtmlAdapterDefinition
  | CustomAdapterDefinition;

export type ValidationStage = "upstream" | "output" | "cameras";

const STAGE_LABEL: Record<ValidationStage, string> = {
  upstream: "upstream response",
  output: "adapter output",
  cameras: "camera list",
};

export class AdapterValidationError extends Error {
  readonly slug: string;
  readonly stage: ValidationStage;
  readonly issues: z.core.$ZodIssue[];

  constructor(slug: string, stage: ValidationStage, error: z.ZodError) {
    super(`${slug}: ${STAGE_LABEL[stage]} failed validation\n${z.prettifyError(error)}`);
    this.name = "AdapterValidationError";
    this.slug = slug;
    this.stage = stage;
    this.issues = error.issues;
  }
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function toIso(value: unknown): unknown {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString();
  }
  return value;
}

/** Fills `resortSlug` and `observedAt` so Zod can check the result against the full contract. */
function stamp(slug: string, parsed: unknown, fetchedAt: Date): unknown {
  if (!isRecord(parsed)) return parsed;
  const { observedAt, ...rest } = parsed;
  const fallback = toIso(observedAt) ?? fetchedAt.toISOString();
  const item = (value: unknown) =>
    isRecord(value)
      ? { ...value, resortSlug: slug, observedAt: toIso(value.observedAt) ?? fallback }
      : value;
  const list = (value: unknown) => (Array.isArray(value) ? value.map(item) : value);
  return {
    ...rest,
    lifts: list(rest.lifts),
    trails: list(rest.trails),
    snow: rest.snow === null || rest.snow === undefined ? undefined : item(rest.snow),
  };
}

const utc = (iso: string) => new Date(iso).toISOString();

/** Validates parsed output against the contract and returns it with every timestamp in UTC. */
export function validateStatus(slug: string, parsed: unknown, fetchedAt: Date): StatusResult {
  const result = StatusResultSchema.safeParse(stamp(slug, parsed, fetchedAt));
  if (!result.success) throw new AdapterValidationError(slug, "output", result.error);
  const { lifts, trails, snow } = result.data;
  return {
    lifts: lifts.map((l) => ({ ...l, observedAt: utc(l.observedAt) })),
    trails: trails.map((t) => ({ ...t, observedAt: utc(t.observedAt) })),
    ...(snow ? { snow: { ...snow, observedAt: utc(snow.observedAt) } } : {}),
  };
}

function validateCameras(slug: string, cameras: unknown): Camera[] {
  const result = z.array(CameraSchema).safeParse(cameras);
  if (!result.success) throw new AdapterValidationError(slug, "cameras", result.error);
  return result.data;
}

/**
 * The one way to write an adapter. Give it a `source` and a `parse` (JSON, several JSON URLs, or
 * HTML), or a `fetchStatus` for anything else. The returned adapter checks the upstream body against
 * `schema` when given and always checks its output against the contract, so a resort that changes
 * its feed fails loudly with the path of the field that broke instead of writing bad rows.
 */
export function defineAdapter<T = unknown>(definition: JsonAdapterDefinition<T>): ResortAdapter;
export function defineAdapter<T = unknown>(
  definition: MultiJsonAdapterDefinition<T>,
): ResortAdapter;
export function defineAdapter(definition: HtmlAdapterDefinition): ResortAdapter;
export function defineAdapter(definition: CustomAdapterDefinition): ResortAdapter;
export function defineAdapter(definition: AdapterDefinition): ResortAdapter {
  const { slug } = definition;
  if (!SLUG.test(slug)) throw new Error(`adapter slug ${JSON.stringify(slug)} must be kebab-case`);

  async function fetchBody(ctx: AdapterContext, source: AdapterSource): Promise<unknown> {
    if (!("urls" in source)) return ctx.fetchJson(source.url, { signal: ctx.signal });
    const entries = await Promise.all(
      Object.entries(source.urls).map(
        async ([name, url]) => [name, await ctx.fetchJson(url, { signal: ctx.signal })] as const,
      ),
    );
    return Object.fromEntries(entries);
  }

  async function load(ctx: AdapterContext): Promise<ParsedStatus> {
    if (!definition.source) return definition.fetchStatus(ctx);
    if (definition.source.format === "html") {
      const html = await ctx.fetchHtml(definition.source.url, { signal: ctx.signal });
      return (definition as HtmlAdapterDefinition).parse(loadHtml(html), ctx);
    }
    const json = definition as JsonAdapterDefinition<unknown> | MultiJsonAdapterDefinition<unknown>;
    const body = await fetchBody(ctx, definition.source);
    if (!json.schema) return json.parse(body, ctx);
    const checked = json.schema.safeParse(body);
    if (!checked.success) throw new AdapterValidationError(slug, "upstream", checked.error);
    return json.parse(checked.data, ctx);
  }

  const fetchCameras = definition.fetchCameras;
  return {
    slug,
    coverage: "live",
    ...(definition.source ? { source: copySource(definition.source) } : {}),
    async fetchStatus(ctx) {
      const fetchedAt = ctx.now();
      return validateStatus(slug, await load(ctx), fetchedAt);
    },
    ...(fetchCameras
      ? {
          fetchCameras: async (ctx: AdapterContext) =>
            validateCameras(slug, await fetchCameras(ctx)),
        }
      : {}),
  };
}
