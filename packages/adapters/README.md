# @firstchair/adapters

One way to write a resort scraper, one way to run them all, one way to know when one is broken.

Every adapter turns a resort's own status feed into the normalized `LiftStatus`, `TrailStatus`, and `SnowReport` records from the spec (depths in centimeters). `defineAdapter()` checks the output against the Zod schemas in `src/schema.ts`, so a resort that changes its feed fails with the path of the field that broke instead of writing bad rows.

## Add a resort in ten lines

1. Find the feed. Open the resort's lift status page, then DevTools → Network → Fetch/XHR, and reload. Look for the JSON response with lift names in it (filter by a lift name, or by `lift`, `status`, `dor`, `report`). Right-click → Copy → Copy URL. That JSON is what the page renders from, and it is far sturdier than the HTML. Only if there is none, scrape the HTML.
2. Copy `src/examples/json-feed.ts` (or `html-page.ts`) to `src/resorts/<slug>.ts`. The slug must match `packages/resorts/data/resorts.json`.
3. Set `source.url` to the URL you copied and `format` to `"json"` or `"html"`.
4. Describe the parts of the feed you read with a Zod `schema`. It is optional, but it turns "the resort renamed a field" into a one-line error.
5. In `parse`, map each lift and trail to `{ sourceId, name, status }` plus the optional fields. `toLiftStatus`, `toTrailStatus`, and `toDifficulty` handle the usual words ("Wind Hold", "Expected 10am", "More Difficult").
6. Set `observedAt` only from a feed timestamp that means "true as of", such as the report's generation time. Leave it out otherwise and the fetch time is used.
7. Add the adapter to `ADAPTERS` in `src/registry.ts`.
8. `pnpm adapters:record <slug>` saves the raw response to `fixtures/<slug>/<date>.json|html` and parses it once.
9. Write `src/resorts/<slug>.test.ts` against that fixture with `runFixture` from `@firstchair/adapters/fixtures`, asserting a few lifts by name and status.
10. `pnpm test`. The registry test also fails if a registered adapter has no fixture or a fixture no longer parses.

```ts
export const copperMountain = defineAdapter({
  slug: "copper-mountain",
  source: { url: "https://…/lifts.json", format: "json" },
  schema: z.object({
    lifts: z.array(z.object({ id: z.string(), name: z.string(), status: z.string() })),
  }),
  parse: (feed) => ({
    lifts: feed.lifts.map((l) => ({
      sourceId: l.id,
      name: l.name,
      status: toLiftStatus(l.status),
    })),
    trails: [],
  }),
});
```

Feeds split across several JSON endpoints name each one in `source.urls`. They are fetched in parallel, and `parse` (and `schema`) get one object keyed by those names. `pnpm adapters:record` saves them as one fixture in the same shape, and `runFixture` answers each URL with its part:

```ts
source: {
  format: "json",
  urls: { report: "https://…/lift-trail-report", snow: "https://…/snow-reports" },
},
parse: ({ report, snow }) => ({ … }),
```

Anything a `source` can't describe uses `fetchStatus(ctx)` instead of `source` and `parse`, calling `ctx.fetchJson` and `ctx.fetchHtml` itself. `pnpm adapters:record` can't record those; save their fixtures by hand.

## Wired resorts

| Resort                                                   | Feed                                                                                                                      | Notes                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Copper Mountain, Eldora                                  | Powdr DOR API on `api.<resort>.com`: `lift-trail-report` and `drupal/snow-reports` (`src/resorts/powdr.ts`)               | Winter alpine trails and terrain parks the resort's page lists (`include` not false). Open acres are summed from open alpine trails, as the resort's page does. Snow report times are Denver wall time.                                                                                                                  |
| Winter Park, Steamboat, Arapahoe Basin                   | MountainPowder `mtnpowder.com/feed?resortId=` 5, 6, 93 (`src/resorts/mtnpowder.ts`)                                       | One request. Mountain areas become `zone` (Mary Jane at Winter Park). Items carry the feed's `LastUpdate`. Snow numbers come from the mid-mountain stake, then summit, then base.                                                                                                                                        |
| Palisades Tahoe, Mammoth, Deer Valley, Solitude, Crystal | MountainPowder, resortId 61, 60, 49, 65, 80 (`src/resorts/mtnpowder.ts`)                                                  | Same parser as Winter Park. Palisades' peaks map to a `Palisades` or `Alpine` zone (the Alpine Meadows legacy feed, 62, is empty). Mammoth's hiking, golf, and bike areas, Solitude's Nordic tracks and beginner carpet, and Deer Valley's gondola mid station are left out, matching each feed's own totals.            |
| Snowbird                                                 | Powdr DOR API on `api.snowbird.com` (`src/resorts/powdr.ts`)                                                              | Same parser as Copper and Eldora.                                                                                                                                                                                                                                                                                        |
| Aspen Mountain, Aspen Highlands, Buttermilk, Snowmass    | `aspensnowmass.com/AspenSnowmass/{LiftStatus,SnowReport,GroomingReport}/Feed?mountain=` (`src/resorts/aspen-snowmass.ts`) | One adapter per mountain, three requests each. Trails come from the grooming report, which lists a run's segments separately, so trail totals run above the snow report's run count. A segment listed twice under one name gets its rating in its id. Uphill routes are left out. Snow report times are Aspen wall time. |
| Big Sky                                                  | Boyne ReportPal `www.bigskyresort.com/api/reportpal?resortName=bs` (`src/resorts/reportpal.ts`)                           | Areas become `zone`; trail ids are scoped to their area because the feed reuses some. A scenic-only tram counts as open, as the resort's own total does. Terrain parks and pipes are `terrain-park` trails.                                                                                                              |
| Jackson Hole                                             | `jacksonhole.com/api/all.json` (`src/resorts/jackson-hole.ts`)                                                            | Runs with no status yet are left out. Double blues are `blue`. Snow numbers come from the mid-mountain stake, then tram summit, then base, as of the feed's `lastModified`.                                                                                                                                              |
| Alta                                                     | The `window.Alta = {…}` object embedded in `alta.com/lift-terrain-status` (`src/resorts/alta.ts`)                         | HTML fetch, JSON inside. The page lists runs under every lift that serves them; each run appears once, zoned under the first. Alta reports no 48-hour or 7-day totals.                                                                                                                                                   |

Lifts and trails keep the feed's status word in `raw` and the resort's own area name in `zone`.

### Field coverage

What each adapter emitted from its 2026-12-02 fixture. A blank means the feed had no value that day, either because it never sends one or because it left it out (Aspen Highlands has no hours while it is closed). Item time is `feed` when lifts and trails carry the feed's own timestamp and `fetch` when they fall back to the fetch time; snow reports use the report's own time wherever the feed gives one.

| Resort             | Lifts | Trails | Zone   | Hours | Waits | Difficulty | Groomed | 24h | 48h | 7d  | Base | Season | Surface | Open acres | Item time |
| ------------------ | ----- | ------ | ------ | ----- | ----- | ---------- | ------- | --- | --- | --- | ---- | ------ | ------- | ---------- | --------- |
| `copper-mountain`  | 23    | 166    | ✓      | ✓     |       | ✓          | ✓       | ✓   | ✓   | ✓   | ✓    | ✓      |         | ✓          | fetch     |
| `winter-park`      | 24    | 172    | ✓      | ✓     |       | ✓          | ✓       | ✓   | ✓   | ✓   | ✓    | ✓      | ✓       | ✓          | feed      |
| `steamboat`        | 24    | 187    | ✓      | ✓     |       | ✓          | ✓       | ✓   | ✓   | ✓   | ✓    | ✓      | ✓       | ✓          | feed      |
| `arapahoe-basin`   | 9     | 155    | ✓      | ✓     |       | ✓          | ✓       | ✓   | ✓   | ✓   | ✓    | ✓      | ✓       | ✓          | feed      |
| `eldora`           | 10    | 63     | ✓      | ✓     |       | ✓          | ✓       | ✓   | ✓   | ✓   | ✓    | ✓      |         | ✓          | fetch     |
| `aspen-mountain`   | 6     | 139    | ✓      | ✓     |       | ✓          | ✓       | ✓   | ✓   | ✓   | ✓    |        |         | ✓          | fetch     |
| `aspen-highlands`  | 5     | 124    | ✓      |       |       | ✓          | ✓       | ✓   | ✓   | ✓   | ✓    |        |         | ✓          | fetch     |
| `buttermilk`       | 5     | 49     | ✓      | ✓     |       | ✓          | ✓       | ✓   | ✓   | ✓   | ✓    |        |         | ✓          | fetch     |
| `snowmass`         | 20    | 130    | ✓      | ✓     |       | ✓          | ✓       | ✓   | ✓   | ✓   | ✓    |        |         | ✓          | fetch     |
| `palisades-tahoe`  | 39    | 301    | ✓      | ✓     | ✓     | ✓          | ✓       | ✓   |     | ✓   | ✓    | ✓      | ✓       | ✓          | feed      |
| `mammoth-mountain` | 25    | 184    | ✓      |       |       | ✓          | ✓       | ✓   | ✓   |     | ✓    | ✓      | ✓       | ✓          | feed      |
| `big-sky`          | 40    | 324    | ✓      | ✓     |       | ✓          | ✓       | ✓   | ✓   | ✓   | ✓    |        |         | ✓          | fetch     |
| `jackson-hole`     | 13    | 151    |        |       |       | ✓          | ✓       | ✓   | ✓   |     | ✓    | ✓      |         |            | fetch     |
| `alta`             | 5     | 118    | trails | ✓     |       | ✓          | ✓       | ✓   |     |     | ✓    | ✓      |         |            | fetch     |
| `snowbird`         | 14    | 150    | ✓      | ✓     |       | ✓          | ✓       | ✓   | ✓   | ✓   | ✓    | ✓      |         | ✓          | fetch     |
| `deer-valley`      | 32    | 234    | ✓      | ✓     |       | ✓          | ✓       | ✓   | ✓   | ✓   | ✓    | ✓      |         |            | feed      |
| `solitude`         | 9     | 90     | ✓      | ✓     |       | ✓          | ✓       | ✓   | ✓   | ✓   | ✓    | ✓      | ✓       | ✓          | feed      |
| `crystal-mountain` | 11    | 86     | ✓      |       |       | ✓          | ✓       | ✓   | ✓   |     | ✓    | ✓      | ✓       | ✓          | feed      |

## The contract

```ts
interface ResortAdapter {
  slug: string;
  coverage: "live" | "none";
  source?:
    { url: string; format: "json" | "html" } | { urls: Record<string, string>; format: "json" };
  fetchStatus(
    ctx: AdapterContext,
  ): Promise<{ lifts: LiftStatus[]; trails: TrailStatus[]; snow?: SnowReport }>;
  fetchCameras?(ctx: AdapterContext): Promise<Camera[]>;
}

type AdapterContext = {
  now(): Date;
  fetchJson(url, opts?): Promise<unknown>;
  fetchHtml(url, opts?): Promise<string>;
  signal?: AbortSignal;
};
```

`resortSlug` is filled in from the adapter's slug. `sourceId` must be unique within lifts and within trails. Lifts and trails may also carry `raw` (the upstream status string) and `zone` (the resort's area name); both are stored with the snapshots. Resorts with no adapter get `nullAdapter(slug)` (`coverage: "none"`, empty lists), so the read API answers the same way for every resort.

## Helpers

- `fetchJson`, `fetchHtml`: a `FirstChair/…` User-Agent with a link to this repo, a 10-second timeout per attempt, one retry on network errors, timeouts, and 5xx (never on 4xx), and an in-memory ETag / Last-Modified cache that turns a 304 into the body already held. The scheduler passes these in through `ctx`.
- `loadHtml(html)`: cheerio (slim build). HTML adapters get the loaded `$` directly in `parse`. `cleanText` collapses whitespace.
- `localTimeToIso(wall, timezone)`: reads a feed timestamp with no offset, such as `"2026-12-01 05:00:00"`, in the resort's time zone. `localWeekday` gives the resort-local weekday for weekly hour tables. `inchesToCm` rounds to one decimal.

## Fixtures and tests

Tests never touch the network. `runFixture(adapter, path)` answers the adapter's fetches with the fixture file and runs the same validation as a live fetch, with the fetch time pinned to noon UTC on the fixture's date. Re-record a fixture when the resort changes its feed, keep the old one if it still parses, and check both in.

## Matching names to the map

Feed names are joined to OpenSkiData lifts and runs by `matchStatus` in `@firstchair/geo`. The rules are in [`packages/geo/README.md`](../geo/README.md#matching-feed-names-to-lifts-and-runs). When the rules miss or pick the wrong feature, add an override in `overrides/<slug>.json` and register the file in `src/overrides.ts`:

```json
{
  "lifts": {
    "0bf6d9e1-9412-44e4-8924-6fc9803d48a2": {
      "name": "Tubing Hill",
      "featureIds": ["way/258694153"],
      "note": "Why this feature: how you checked it."
    }
  },
  "trails": {}
}
```

Keys are the feed's `sourceId`. `name` is the feed's name, kept so the file reads on its own and checked by the tests. An empty `featureIds` marks an item with no feature, which stops the matcher from guessing one. Overrides always win over name matching.

`pnpm match:report <slug>` prints lift and trail coverage, the unmatched items with the three nearest OpenSkiData names and their ids, every match with its method, stale overrides, and named features nothing matched. Without a slug it prints coverage for every adapter. By default it reads the latest feed fixture and OpenSkiData from `packages/geo/data` (a local ingest run with `--no-upload`), falling back to the committed `fixtures/<slug>/openskidata.json`. `--live` fetches the feed, `--manifest <url>` reads a published geo build, and `--save` rewrites `openskidata.json` from whichever build it read. `src/coverage.test.ts` holds the Colorado resorts to every lift matched (Steamboat's two known gaps excepted) and at least 85% of trails, and checks that every override still names a real feed item and feature.

## Cameras

Each resort's webcams live in `cameras/<slug>.json`, registered in `src/cameras.ts`, beside `overrides/<slug>.json`. `camerasFor(slug)` returns them (an empty list for a resort with no file), and the web app serves them at `GET /api/resorts/<slug>/cameras`.

```json
{
  "id": "copper-mountain-union-peak",
  "resortSlug": "copper-mountain",
  "name": "Union Peak",
  "kind": "jpeg",
  "url": "https://watch.hdrelay.io/poster/…jpg",
  "position": [-106.17495, 39.46833, 3749],
  "bearing": 25,
  "fov": 70,
  "refreshSeconds": 300,
  "attribution": "© Copper Mountain Resort",
  "attributionUrl": "https://www.coppercolorado.com/the-mountain/webcams/",
  "placement": "Where the camera is and how you placed it."
}
```

- `kind` is one of `jpeg` (a still the viewer reloads every `refreshSeconds`), `mjpeg`, `hls`, `youtube`, or `iframe` (a vendor's player page, and the fallback for anything else). `inferCameraKind(url)` reads the kind from the URL's shape, and a file whose declared kind disagrees with it fails validation. Only `jpeg` cams carry `refreshSeconds`.
- `position` is `[lng, lat, elevation in metres]`. Place the camera on the mapped feature it sits on (a lift station, lodge, or summit from OpenStreetMap) and take the elevation from the Terrarium DEM at that point, so it lands on the terrain the map draws. `bearing` is the compass direction the lens faces and `fov` its horizontal angle; leave both out when they're unknown or meaningless, as for snow stakes.
- `attributionUrl` is the resort's own webcam page. The viewer links to it when a camera can't be shown here.
- `placement` says what the position is based on and whether the bearing came from the setup or is an estimate. It is checked in the file and dropped before the registry is served.

The files are parsed when `src/cameras.ts` loads, so a camera missing its position or attribution, with a wrong slug, a duplicate or unprefixed id, or plain `http` fails the tests and the build. `src/cameras.test.ts` also holds every camera to within 8 km of its resort and between its base and summit elevations.

Resort sites and camera hosts are not reachable from the agent VMs, so the first URLs came from public webcam catalogues. The YouTube cams (Winter Park and Steamboat) were checked live on the resorts' own channels. The HDRelay, Dirigo, and `cams.winterparkresort.com` URLs have not been fetched yet: check them from a normal network before relying on them. A-Basin's Pali + Molly player URL is signed and expires in October 2027. Copper's Aerie and Terrain Park cams are left out until their positions are known.

## Scheduling and staleness

The `status` cron job in `apps/web` runs every due registered adapter in parallel. Each one is isolated: a throw, a validation error, a 25-second timeout, or a failed database write becomes that adapter's own `adapter_run` row (`job = "status"`, `adapter = <slug>`, with duration, counts, and error text) and never fails the batch. Successful fetches are appended to the snapshot tables, every row of one fetch sharing `fetched_at`. Before the write, names are matched against the published geo build (`NEXT_PUBLIC_GEO_MANIFEST_URL`) and each row stores `feature_id` and `feature_ids`. Both stay null when no build is published or matching fails, and the write goes ahead.

An adapter is due every 10 minutes between 06:00 and 18:00 resort local time and hourly otherwise, counted from its last attempt whether it succeeded or not, so a broken feed is not hammered. Data is stale when its newest `observedAt` is more than 30 minutes old during those hours; outside them nothing is stale. The rules live in `src/schedule.ts`.
