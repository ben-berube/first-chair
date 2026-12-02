import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { FeatureSnapshotSchema, type FeatureSnapshot } from "@firstchair/geo";

import type { AdapterContext, AdapterSource, ResortAdapter } from "./define.ts";
import { http as defaultHttp, type HttpClient } from "./http.ts";
import type { StatusResult } from "./schema.ts";

export const FIXTURES_DIR = fileURLToPath(new URL("../fixtures", import.meta.url));

const FIXTURE_NAME = /^(\d{4}-\d{2}-\d{2})\.(json|html)$/;

const extensionFor = (format: AdapterSource["format"]) => (format === "json" ? "json" : "html");

/** `YYYY-MM-DD` in UTC. */
export const fixtureDate = (at: Date) => at.toISOString().slice(0, 10);

export function fixturePath(
  slug: string,
  date: string,
  format: AdapterSource["format"],
  dir: string = FIXTURES_DIR,
): string {
  return join(dir, slug, `${date}.${extensionFor(format)}`);
}

/** Recorded fixtures for `slug`, oldest first. */
export function listFixtures(slug: string, dir: string = FIXTURES_DIR): string[] {
  const folder = join(dir, slug);
  if (!existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((name) => FIXTURE_NAME.test(name))
    .sort()
    .map((name) => join(folder, name));
}

export function latestFixture(slug: string, dir: string = FIXTURES_DIR): string | undefined {
  return listFixtures(slug, dir).at(-1);
}

/** Noon UTC on the fixture's date, so items stamped with the fetch time are deterministic. */
function fixtureNow(path: string): Date {
  const date = FIXTURE_NAME.exec(basename(path))?.[1];
  return date ? new Date(`${date}T12:00:00.000Z`) : new Date(0);
}

/** OpenSkiData lifts and runs for a resort, as `FeatureSnapshot`, next to its feed fixtures. */
export function featureFixturePath(slug: string, dir: string = FIXTURES_DIR): string {
  return join(dir, slug, "openskidata.json");
}

export function readFeatureFixture(
  slug: string,
  dir: string = FIXTURES_DIR,
): FeatureSnapshot | undefined {
  const path = featureFixturePath(slug, dir);
  if (!existsSync(path)) return undefined;
  return FeatureSnapshotSchema.parse(JSON.parse(readFileSync(path, "utf8")));
}

/** One feature per line, so a new OpenSkiData build diffs by feature. */
export function writeFeatureFixture(
  slug: string,
  snapshot: FeatureSnapshot,
  dir: string = FIXTURES_DIR,
): string {
  const path = featureFixturePath(slug, dir);
  const list = (features: FeatureSnapshot["lifts"]) =>
    features.length
      ? `[\n${features.map((f) => `    ${JSON.stringify({ id: f.id, name: f.name, status: f.status })}`).join(",\n")}\n  ]`
      : "[]";
  const body = [
    "{",
    `  "build": ${JSON.stringify(snapshot.build)},`,
    `  "attribution": ${JSON.stringify(snapshot.attribution)},`,
    `  "lifts": ${list(snapshot.lifts)},`,
    `  "trails": ${list(snapshot.trails)}`,
    "}",
    "",
  ].join("\n");
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
  return path;
}

export type FixtureOptions = {
  now?: () => Date;
  /** A multi-URL source. Each request is answered with the fixture's part under that URL's name. */
  source?: AdapterSource;
};

/**
 * An adapter context that answers every request with the fixture's contents and never touches the
 * network. A `.json` fixture only serves `fetchJson` and an `.html` one only `fetchHtml`.
 */
export function fixtureContext(path: string, options: FixtureOptions = {}): AdapterContext {
  const body = readFileSync(path, "utf8");
  const ext = extname(path);
  const now = options.now ?? (() => fixtureNow(path));
  const parts =
    options.source && "urls" in options.source
      ? new Map(Object.entries(options.source.urls).map(([name, url]) => [url, name]))
      : null;
  return {
    now,
    async fetchJson<T>(url: string) {
      if (ext !== ".json")
        throw new Error(`${basename(path)} is not JSON but the adapter called fetchJson`);
      const json = JSON.parse(body);
      if (!parts) return json as T;
      const name = parts.get(url);
      if (name === undefined || !(name in json)) {
        throw new Error(`${basename(path)} has no response recorded for ${url}`);
      }
      return json[name] as T;
    },
    async fetchHtml() {
      if (ext !== ".html")
        throw new Error(`${basename(path)} is not HTML but the adapter called fetchHtml`);
      return body;
    },
  };
}

/** Runs an adapter against a recorded fixture through the same validation as a live fetch. */
export function runFixture(
  adapter: ResortAdapter,
  path: string,
  options: { now?: () => Date } = {},
): Promise<StatusResult> {
  return adapter.fetchStatus(fixtureContext(path, { ...options, source: adapter.source }));
}

export type RecordOptions = {
  http?: Pick<HttpClient, "fetchText">;
  now?: Date;
  dir?: string;
};

async function recordBody(
  source: AdapterSource,
  http: Pick<HttpClient, "fetchText">,
): Promise<string> {
  const accept = source.format === "json" ? "application/json" : "text/html";
  const fetchRaw = (url: string) => http.fetchText(url, { headers: { accept } });
  if (source.format === "html") return fetchRaw(source.url);
  const pretty = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;
  if (!("urls" in source)) return pretty(JSON.parse(await fetchRaw(source.url)));
  const entries = await Promise.all(
    Object.entries(source.urls).map(async ([name, url]) => [name, JSON.parse(await fetchRaw(url))]),
  );
  return pretty(Object.fromEntries(entries));
}

/**
 * Fetches the adapter's `source` once and saves the raw response as `fixtures/<slug>/<date>.json`
 * or `.html` (JSON is pretty-printed so diffs between recordings stay readable). A multi-URL source
 * is saved as one JSON object keyed by the names in `source.urls`. Recording again on the same day
 * replaces that day's file.
 */
export async function recordFixture(
  adapter: ResortAdapter,
  options: RecordOptions = {},
): Promise<{ path: string; bytes: number }> {
  const { source } = adapter;
  if (!source) {
    throw new Error(`${adapter.slug} has no source to record; write its fixture by hand`);
  }
  const body = await recordBody(source, options.http ?? defaultHttp);
  const path = fixturePath(
    adapter.slug,
    fixtureDate(options.now ?? new Date()),
    source.format,
    options.dir,
  );
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
  return { path, bytes: Buffer.byteLength(body) };
}
