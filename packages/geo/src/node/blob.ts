import { BlobNotFoundError, head, put } from "@vercel/blob";
import { GEO_MANIFEST_PATH, GeoManifestSchema, type GeoManifest } from "../manifest.ts";

const MANIFEST_MAX_AGE_SECONDS = 60;

export async function readPublishedManifest(token: string): Promise<GeoManifest | undefined> {
  let url: string;
  try {
    url = (await head(GEO_MANIFEST_PATH, { token })).url;
  } catch (err) {
    if (err instanceof BlobNotFoundError) return undefined;
    throw err;
  }
  const res = await fetch(`${url}?t=${Date.now()}`);
  if (!res.ok) throw new Error(`GET ${GEO_MANIFEST_PATH} failed: ${res.status}`);
  return GeoManifestSchema.parse(await res.json());
}

/** Uploads one file and returns the store's public origin (for the manifest's baseUrl). */
export async function uploadFile(
  token: string,
  pathname: string,
  body: string,
  contentType: string,
): Promise<string> {
  const isManifest = pathname === GEO_MANIFEST_PATH;
  const result = await put(pathname, body, {
    access: "public",
    token,
    contentType,
    addRandomSuffix: false,
    allowOverwrite: true,
    ...(isManifest ? { cacheControlMaxAge: MANIFEST_MAX_AGE_SECONDS } : {}),
  });
  return `${new URL(result.url).origin}/`;
}

export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
