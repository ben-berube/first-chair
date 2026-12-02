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

| Resort                                 | Feed                                                                                                        | Notes                                                                                                                                                                                                   |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Copper Mountain, Eldora                | Powdr DOR API on `api.<resort>.com`: `lift-trail-report` and `drupal/snow-reports` (`src/resorts/powdr.ts`) | Winter alpine trails and terrain parks the resort's page lists (`include` not false). Open acres are summed from open alpine trails, as the resort's page does. Snow report times are Denver wall time. |
| Winter Park, Steamboat, Arapahoe Basin | MountainPowder `mtnpowder.com/feed?resortId=` 5, 6, 93 (`src/resorts/mtnpowder.ts`)                         | One request. Mountain areas become `zone` (Mary Jane at Winter Park). Items carry the feed's `LastUpdate`. Snow numbers come from the mid-mountain stake, then summit, then base.                       |

Lifts and trails keep the feed's status word in `raw` and the resort's own area name in `zone`.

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
- `normalizeName(name)`: lowercase, accents and punctuation dropped, "lift", "express", "chair", "quad" removed, numerals to words. `"American Eagle Express Lift"` → `"american eagle"`, `"Lift 6"` → `"six"`. Used to match feed names to OpenStreetMap lifts.

## Fixtures and tests

Tests never touch the network. `runFixture(adapter, path)` answers the adapter's fetches with the fixture file and runs the same validation as a live fetch, with the fetch time pinned to noon UTC on the fixture's date. Re-record a fixture when the resort changes its feed, keep the old one if it still parses, and check both in.

## Scheduling and staleness

The `status` cron job in `apps/web` runs every due registered adapter in parallel. Each one is isolated: a throw, a validation error, a 25-second timeout, or a failed database write becomes that adapter's own `adapter_run` row (`job = "status"`, `adapter = <slug>`, with duration, counts, and error text) and never fails the batch. Successful fetches are appended to the snapshot tables, every row of one fetch sharing `fetched_at`.

An adapter is due every 10 minutes between 06:00 and 18:00 resort local time and hourly otherwise, counted from its last attempt whether it succeeded or not, so a broken feed is not hammered. Data is stale when its newest `observedAt` is more than 30 minutes old during those hours; outside them nothing is stale. The rules live in `src/schedule.ts`.
