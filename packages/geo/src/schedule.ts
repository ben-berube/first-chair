/**
 * OpenSkiData's terms allow one automated download per day. A day's build is downloaded once;
 * a newer build waits until this many hours after the last download. 20 rather than 24 so a
 * daily schedule that drifts by a few minutes is never blocked.
 */
export const MIN_DOWNLOAD_INTERVAL_HOURS = 20;

export type IngestDecision =
  | { kind: "up-to-date"; reason: string }
  | { kind: "throttled"; reason: string; nextAllowedAt: string }
  | { kind: "use-cache"; reason: string }
  | { kind: "download"; reason: string };

export function decideIngest(input: {
  /** Build id from metadata.json. */
  build: string;
  /** Build id in the published (or local) manifest. */
  publishedBuild?: string;
  /** Build id whose files are already in the download cache. */
  cachedBuild?: string;
  /** Most recent download, from the cache or the published manifest. */
  lastDownloadAt?: string;
  now: Date;
  /** Reprocess even when the published build is current. Never bypasses the download limit. */
  force?: boolean;
}): IngestDecision {
  const { build, publishedBuild, cachedBuild, lastDownloadAt, now, force } = input;
  if (!force && publishedBuild === build) {
    return { kind: "up-to-date", reason: `build ${build} is already published` };
  }
  if (cachedBuild === build) {
    return { kind: "use-cache", reason: `build ${build} is already downloaded` };
  }
  if (lastDownloadAt) {
    const next = new Date(Date.parse(lastDownloadAt) + MIN_DOWNLOAD_INTERVAL_HOURS * 3600_000);
    if (next > now) {
      return {
        kind: "throttled",
        reason: `last download was ${lastDownloadAt}; OpenSkiData allows one per day`,
        nextAllowedAt: next.toISOString(),
      };
    }
  }
  return { kind: "download", reason: `new build ${build}` };
}
