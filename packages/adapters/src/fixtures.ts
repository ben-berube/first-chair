import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";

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

/**
 * An adapter context that answers every request with the fixture's contents and never touches the
 * network. A `.json` fixture only serves `fetchJson` and an `.html` one only `fetchHtml`.
 */
export function fixtureContext(path: string, options: { now?: () => Date } = {}): AdapterContext {
  const body = readFileSync(path, "utf8");
  const ext = extname(path);
  const now = options.now ?? (() => fixtureNow(path));
  return {
    now,
    async fetchJson<T>() {
      if (ext !== ".json")
        throw new Error(`${basename(path)} is not JSON but the adapter called fetchJson`);
      return JSON.parse(body) as T;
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
  return adapter.fetchStatus(fixtureContext(path, options));
}

export type RecordOptions = {
  http?: Pick<HttpClient, "fetchText">;
  now?: Date;
  dir?: string;
};

/**
 * Fetches the adapter's `source` once and saves the raw response as `fixtures/<slug>/<date>.json`
 * or `.html` (JSON is pretty-printed so diffs between recordings stay readable). Recording again
 * on the same day replaces that day's file.
 */
export async function recordFixture(
  adapter: ResortAdapter,
  options: RecordOptions = {},
): Promise<{ path: string; bytes: number }> {
  const { source } = adapter;
  if (!source) {
    throw new Error(`${adapter.slug} has no single source to record; write its fixture by hand`);
  }
  const http = options.http ?? defaultHttp;
  const raw = await http.fetchText(source.url, {
    headers: { accept: source.format === "json" ? "application/json" : "text/html" },
  });
  const body = source.format === "json" ? `${JSON.stringify(JSON.parse(raw), null, 2)}\n` : raw;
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
