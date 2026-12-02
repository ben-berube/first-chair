# @firstchair/geo

Runs, lifts, and ski area outlines for every resort in [`packages/resorts`](../resorts), from [OpenSkiData](https://openskimap.org) (OpenStreetMap). The ingest runs once a day in GitHub Actions and publishes per-resort GeoJSON to Vercel Blob.

The package root (`@firstchair/geo`) is browser-safe: the attribution constant, the manifest schema, and URL helpers. Everything that touches the file system or network lives in `src/node` and `scripts`.

## Running the ingest

```sh
pnpm --filter @firstchair/geo ingest-openskidata                           # every resort
pnpm --filter @firstchair/geo ingest-openskidata --resort copper-mountain  # one resort
pnpm --filter @firstchair/geo ingest-openskidata --help
```

A full run takes under a minute after the download. It needs Node 22.18 or newer, which runs the TypeScript directly.

| Flag                   | Effect                                                                                  |
| ---------------------- | --------------------------------------------------------------------------------------- |
| `--resort <slug>`      | Only these resorts (repeatable or comma-separated).                                     |
| `--uses <list>`        | Run uses to keep. Default `downhill,snow_park,connection`; `all` keeps nordic, skitour… |
| `--force`              | Reprocess a build that is already published. Never downloads twice in a day.            |
| `--offline`            | Use the cached download without fetching `metadata.json`.                               |
| `--check`              | Print what a run would do, then exit. Fetches only `metadata.json`.                     |
| `--rematch`            | Ignore ids already in the registry and match by name and location.                      |
| `--no-registry`        | Don't write ids back to the registry.                                                   |
| `--no-upload`          | Don't publish even when `BLOB_READ_WRITE_TOKEN` is set.                                 |
| `--out`, `--cache-dir` | Override `packages/geo/data` and `packages/geo/.cache/openskidata` (both gitignored).   |

## Once a day

OpenSkiData rebuilds about once a day. The ingest reads [`metadata.json`](https://tiles.openskimap.org/metadata.json) first and uses `run.finishedAt` as the build id (for example `20261201T005514Z`). It then decides, in order:

1. **up-to-date**: the published manifest (or the local one, without a token) already has this build. Exit.
2. **use-cache**: this build is already downloaded. Reprocess it without downloading.
3. **throttled**: the last download was less than 20 hours ago. Exit. `--force` does not override this.
4. **download**: stream the three gzipped files (`ski_areas`, `runs`, `lifts`, about 300 MB compressed) into the cache.

Downloads are streamed and parsed one feature at a time; the 900 MB runs file is never held in memory. The last download time is kept both in the cache and in the published manifest, so the 20-hour rule holds on a fresh CI runner too.

## Matching resorts to ski areas

Each registry resort maps to one or more OpenSkiData ski areas (Big Bear is Bear Mountain plus Snow Summit). Only ski areas with downhill runs are candidates. The ingest tries, in order:

1. **Registry ids.** `openSkiData.skiAreaIds`, `wikidataId`, or `osmIds` already in the registry, within 50 km of the resort.
2. **Name.** Ski areas within 15 km of the resort center or weather points whose names share the distinctive words of the resort name ("Copper Mountain" matches "Copper Mountain Resort"; generic words like _ski_, _resort_, and _mountain_ don't count). Close runners-up within 0.2 of the best score are kept too, as are areas whose outline contains the resort.
3. **Location.** Ski areas whose outline contains the resort center or a weather point, or that lie within 1 km. These are flagged in the log for review.

Matched `skiAreaIds`, `wikidataId`, and `osmIds` are written back to `packages/resorts/data/resorts.json`. This script is the only thing allowed to edit those fields. The run log lists unmatched resorts with the nearest ski areas, and ski areas shared by two resorts (Zermatt and Cervinia share one).

**To fix a match by hand,** add the ski area's OpenStreetMap id (`relation/4642556`) or Wikidata id to the resort's `openSkiData` and rerun. Find ids by clicking the area on [openskimap.org](https://openskimap.org).

## Matching feed names to lifts and runs

`matchStatus(status, index, overrides)` joins a resort feed's lifts and trails to OpenSkiData lifts and runs (`src/feature-match.ts`). Feed lifts only match lifts, and feed trails only match runs. Features are keyed by `assignFeatureIds`, which is the same lowest-OpenStreetMap-id scheme the map draws them under (`way/48031627`), because OpenSkiData's own ids are content hashes that change every build. For each feed item, in order:

1. **Override.** The resort's `overrides.json` entry for the item's `sourceId`, when at least one of its feature ids is in this build. An empty list means the item has no feature. An override whose ids have all left the build is reported as stale, and the item falls through to name matching.
2. **Exact name.** Both sides normalized by `nameWords`: lowercase, accents and apostrophes dropped, numerals and ordinals spelled out, "(U)" and "(L)" read as upper and lower, "Hi" as "High", "EZ" as "Easy", and lift-kind words removed (lift, chair, express, quad, carpet, conveyor, tow, poma, "high speed", and so on). The words are then compared run together, so "Lift 6" is "Six", "Super Bee" is "SuperBee", and "Excelerator Express" is "Excelerator".
3. **Token-set similarity** of at least `FUZZY_MATCH_THRESHOLD` (0.6): a weighted Dice score over shared words, allowing one typo in words of five letters or more. Generic words (upper, lower, run, trail, bowl, glade, gondola) count half, and at least one distinctive word must be shared. Only names no exact match took are candidates. A tie is accepted only when the feed name is contained in every tied name. When several feed names reach the same feature, the best-scoring ones keep it.
4. Otherwise the item is unmatched.

A matched name covers every feature of that name in the resort, so a trail mapped as several segments gets all of them (`featureIds`), with `featureId` the first. Proposed, planned, and abandoned features lose to an operating one of the same name. `nearestNames` and `unclaimedFeatures` feed the coverage report (`pnpm match:report`, in `packages/adapters`).

## Filtering runs and lifts

A run or lift belongs to a resort when its `skiAreas` link names a matched ski area. About a sixth of runs have no link, often in-bounds expert terrain; those are kept when any vertex is inside a matched area outline or within 200 m of it. Runs keep downhill uses (`downhill`, `snow_park`, `connection`) unless `--uses` says otherwise.

## Outputs

```
data/resorts/<slug>/area.geojson     matched ski area outlines
data/resorts/<slug>/runs.geojson     runs (LineString or Polygon)
data/resorts/<slug>/lifts.geojson    lifts
data/resorts/<slug>/summary.json     runs by difficulty, lifts by type, lengths, elevation, bbox
data/manifest.json
```

Feature properties are OpenSkiData's, minus the bulky `places` and `viewportHint`, with `skiAreas` replaced by `skiAreaIds`.

With `BLOB_READ_WRITE_TOKEN` set, files upload to `geo/<build>/<slug>/…` and the manifest to `geo/manifest.json` (cached for 60 seconds). Builds are immutable paths; only the manifest changes. The app reads the manifest and builds file URLs with `resortGeoUrl`:

```ts
import { GeoManifestSchema, resortGeoUrl, OPENSKIDATA_ATTRIBUTION } from "@firstchair/geo";

const manifest = GeoManifestSchema.parse(await (await fetch(manifestUrl)).json());
const runsUrl = resortGeoUrl(manifest, "copper-mountain", "runs");
```

## Attribution

Any view that shows this data must credit OpenStreetMap contributors (ODbL) and OpenSkiMap. Use `OPENSKIDATA_ATTRIBUTION` (`text`, `html`, and `links`); the manifest repeats the text.

## GitHub Action

[`.github/workflows/openskidata.yml`](../../.github/workflows/openskidata.yml) runs daily at 06:30 UTC and on manual dispatch (optional `force` and `resort` inputs).

1. `--check` fetches only `metadata.json` and stops when the build is published or the 20-hour rule applies.
2. Otherwise it restores that build's download from the Actions cache, ingests, uploads, and saves the cache even if the ingest failed, so a retry never downloads again.
3. If registry ids changed, it opens or updates a pull request from `openskidata/registry-ids`.

It needs the `BLOB_READ_WRITE_TOKEN` repository secret to publish, and "Allow GitHub Actions to create and approve pull requests" enabled to open the registry PR. PRs opened with the default token don't trigger CI; close and reopen one to run checks.
