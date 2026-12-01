import { createReadStream } from "node:fs";
import { pipeline } from "node:stream";
import { createGunzip } from "node:zlib";

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const OPEN_OBJECT = 0x7b;
const CLOSE_OBJECT = 0x7d;
const OPEN_ARRAY = 0x5b;
const CLOSE_ARRAY = 0x5d;

/**
 * Yields each feature of a GeoJSON FeatureCollection as it streams past, holding at most one
 * feature in memory. Scans raw bytes: JSON structural characters are ASCII and never occur
 * inside a multi-byte UTF-8 sequence, so no decoding is needed until a feature is complete.
 */
export async function* parseFeatureCollection<T = unknown>(
  chunks: AsyncIterable<Uint8Array>,
): AsyncGenerator<T> {
  const stack: number[] = [];
  let inString = false;
  let escaped = false;
  let capturing = false;
  let pending: Buffer[] = [];

  for await (const raw of chunks) {
    const chunk = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    let start = 0;
    for (let i = 0; i < chunk.length; i++) {
      const b = chunk[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (b === BACKSLASH) escaped = true;
        else if (b === QUOTE) inString = false;
        continue;
      }
      if (b === QUOTE) {
        inString = true;
      } else if (b === OPEN_OBJECT || b === OPEN_ARRAY) {
        if (
          b === OPEN_OBJECT &&
          !capturing &&
          stack.length === 2 &&
          stack[0] === OPEN_OBJECT &&
          stack[1] === OPEN_ARRAY
        ) {
          capturing = true;
          start = i;
        }
        stack.push(b);
      } else if (b === CLOSE_OBJECT || b === CLOSE_ARRAY) {
        stack.pop();
        if (capturing && stack.length === 2) {
          pending.push(chunk.subarray(start, i + 1));
          yield JSON.parse(Buffer.concat(pending).toString("utf8")) as T;
          pending = [];
          capturing = false;
        }
      }
    }
    if (capturing) pending.push(Buffer.from(chunk.subarray(start)));
  }
  if (capturing || stack.length > 0 || inString) {
    throw new Error("FeatureCollection ended early; the download is probably truncated");
  }
}

/** Streams the features of a gzipped GeoJSON FeatureCollection file. */
export function streamGzipFeatures<T = unknown>(path: string): AsyncGenerator<T> {
  const gunzip = createGunzip();
  pipeline(createReadStream(path), gunzip, (err) => {
    if (err) gunzip.destroy(err);
  });
  return parseFeatureCollection<T>(gunzip);
}
