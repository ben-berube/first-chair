# @firstchair/resorts

Typed registry of every Ikon Pass destination for the 2026/27 season. Everything downstream keys off `slug`.

```ts
import { getResort, listResorts, searchResorts } from "@firstchair/resorts";

getResort("copper-mountain");
listResorts({ tier: "unlimited", country: "US" });
searchResorts("kitzbuhel");
```

## Data

The data lives in [`data/resorts.json`](data/resorts.json) and is meant to be edited by hand. `pnpm build` validates it against the Zod schema in [`src/schema.ts`](src/schema.ts) and fails on bad data, and importing the package parses it again.

- **One record per skiable mountain.** Multi-mountain destinations (Aspen Snowmass, SkiBig3, Valle d'Aosta, Killington-Pico, and the NZ trio) get one record per mountain plus a shared `group`. Ikon counts a group as one destination, so tier counts use `destinationId(resort)`, which is `group ?? slug`.
- **Tiers and counts.** Unlimited 18, seven-day 60, bonus 14, matching Ikon's access-details page. Alta and Snowbird count as two seven-day destinations even though they share 7 days. The tests assert these counts.
- **`ikonCode`** is Ikon's resort code (`COP`, `ASN-AJAX`). Bonus mountains don't have one.
- **`country`** is an ISO 3166-1 alpha-2 code. Adding a country means adding its bounds to `COUNTRY_BOUNDS`. The schema rejects any center, camera, or weather point outside those bounds.
- **`elevation`** values are the resort's published base and summit, in meters. Some published summits are hike-to (A-Basin, Aspen Highlands). Where a resort publishes no stats, the values come from the lowest and highest OpenSkiData lift stations.
- **`weatherPoints`** sit at real lift stations: the bottom and top stations nearest the published elevations. Their elevations are the published values.
- **`camera`** is a starting pose: centered between the base and summit points and facing uphill from base to summit, at pitch 60. Hand-tune poses freely.
- **`openSkiData`** is written by `pnpm --filter @firstchair/geo ingest-openskidata`, the only script allowed to edit it. To fix a bad or missing match, add the ski area's OpenStreetMap id (`relation/…` or `way/…`) or Wikidata id here and rerun; the ingest matches on those ids first. See [`packages/geo`](../geo/README.md).
- **`snotelStationIds`** are one to three NRCS SNOTEL station triplets (`415:CO:SNTL`) within 25 km of the resort and inside its elevation span, nearest first. `pnpm --filter @firstchair/weather snotel:map` writes them, and `--check` compares the registry with the AWDB station list. US resorts only.
- **`nws`** caches the resort's NWS forecast grid, forecast zone, and county, written by `pnpm --filter @firstchair/weather nws:resolve`. Optional: the weather job looks the grid up itself when it is missing. US resorts only.

## Checking against Ikon

```bash
pnpm --filter @firstchair/resorts verify:ikon               # 26/27 Ikon Pass
pnpm --filter @firstchair/resorts verify:ikon ikonpass2728  # a later season
```

This command compares the registry with the JSON behind <https://www.ikonpass.com/en/access-details> and the bonus list in Ikon's CMS, and exits non-zero on any difference. It needs network access, so CI doesn't run it.
