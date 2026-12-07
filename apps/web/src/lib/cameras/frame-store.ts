import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

import { del, get, put } from "@vercel/blob";

/** Where archived frames go: a private Vercel Blob store in production, a directory in local development. */
export type FrameStore = {
  kind: "vercel-blob" | "local";
  /** Writes a JPEG at `pathname` and returns the URL recorded in `cam_snapshot.blob_url`. */
  put(pathname: string, body: Uint8Array): Promise<string>;
  /** The frame at `pathname`, or null when it is not there. */
  get(pathname: string): Promise<{ body: ReadableStream<Uint8Array> | Uint8Array } | null>;
  /** Deletes by the URLs `put` returned. Missing frames are not an error. */
  del(urls: readonly string[]): Promise<void>;
};

/**
 * The cams archive needs its own private store, so frames are reachable only through this app and not at a public
 * Blob URL that could be shared or scraped.
 */
export function vercelBlobFrameStore(token: string): FrameStore {
  return {
    kind: "vercel-blob",
    async put(pathname, body) {
      const blob = await put(pathname, Buffer.from(body), {
        access: "private",
        token,
        contentType: "image/jpeg",
        addRandomSuffix: false,
        allowOverwrite: true,
      });
      return blob.url;
    },
    async get(pathname) {
      const result = await get(pathname, { access: "private", token });
      if (!result || result.statusCode !== 200 || !result.stream) return null;
      return { body: result.stream };
    },
    async del(urls) {
      const blobs = urls.filter((url) => url.startsWith("https://"));
      if (blobs.length) await del(blobs, { token });
    },
  };
}

const LOCAL_SCHEME = "local:";

/** Stands in for Blob with a directory, for development and tests. URLs are `local:<pathname>`. */
export function localFrameStore(root: string): FrameStore {
  const base = resolve(root);
  const fileFor = (pathname: string) => {
    const file = resolve(base, pathname);
    if (!file.startsWith(base + sep)) throw new Error(`pathname escapes the store: ${pathname}`);
    return file;
  };
  return {
    kind: "local",
    async put(pathname, body) {
      const file = fileFor(pathname);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, body);
      return `${LOCAL_SCHEME}${pathname}`;
    },
    async get(pathname) {
      try {
        return { body: new Uint8Array(await readFile(fileFor(pathname))) };
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw err;
      }
    },
    async del(urls) {
      await Promise.all(
        urls
          .filter((url) => url.startsWith(LOCAL_SCHEME))
          .map((url) => rm(fileFor(url.slice(LOCAL_SCHEME.length)), { force: true })),
      );
    },
  };
}

export const DEFAULT_LOCAL_FRAME_DIR = ".blob";

/**
 * `CAMS_BLOB_READ_WRITE_TOKEN` selects the private Blob store. Without it the archive uses a local directory
 * (`CAMS_LOCAL_BLOB_DIR`, default `.blob` in the app), except on Vercel and GitHub Actions, where nothing on disk
 * outlives the run and the archive is off until the token is set.
 */
export function frameStoreFromEnv(
  env: Readonly<Record<string, string | undefined>> = process.env,
): FrameStore | null {
  const token = env.CAMS_BLOB_READ_WRITE_TOKEN;
  if (token) return vercelBlobFrameStore(token);
  if (env.VERCEL || env.GITHUB_ACTIONS) return null;
  return localFrameStore(env.CAMS_LOCAL_BLOB_DIR || join(process.cwd(), DEFAULT_LOCAL_FRAME_DIR));
}

export const FRAME_STORE_MISSING =
  "CAMS_BLOB_READ_WRITE_TOKEN is not set, so there is nowhere to archive frames";
