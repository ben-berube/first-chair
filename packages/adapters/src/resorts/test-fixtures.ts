import { readFileSync, writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { latestFixture } from "../fixtures.ts";

/** The resort's newest recorded fixture. Fails the test when there is none. */
export function fixtureFor(slug: string): string {
  const path = latestFixture(slug);
  if (!path) throw new Error(`no fixture for ${slug}; run pnpm adapters:record ${slug}`);
  return path;
}

/**
 * A copy of the resort's newest JSON fixture, edited, under the same file name so the pinned fetch
 * time stays the same. For tests of feeds that change shape or use words the recording didn't.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function editedFixture(slug: string, edit: (feed: any) => void): Promise<string> {
  const source = fixtureFor(slug);
  const feed = JSON.parse(readFileSync(source, "utf8"));
  edit(feed);
  const path = join(await mkdtemp(join(tmpdir(), `${slug}-`)), basename(source));
  writeFileSync(path, JSON.stringify(feed));
  return path;
}
