# FirstChair

Jarvis for every Ikon Pass mountain.

FirstChair is an interactive 3D explorer for every Ikon Pass resort, rendered on real terrain. Fly from the globe into any mountain and see:

- **Live lifts and trails**: open, closed, and on-hold status, updated every few minutes from public resort data.
- **Snow timeline**: scrub the last week of snowfall, depth, wind, and temperature at base, mid, and summit.
- **Webcams**: live cams pinned on the mountain, with a timelapse archive that plays in sync with the snow timeline.
- **Jarvis day planner**: ask "where should I ski this morning?" and the agent drives the map, highlights a zone, and lists the lifts to ride.

Copper Mountain is the headline resort, followed by the rest of Colorado.

## Local setup

Requires Node 22+ and pnpm 10 (`corepack enable` provides pnpm).

```bash
pnpm install
pnpm dev
```

Then open http://localhost:3000. No environment variables are needed: the 3D map runs on Esri World Imagery and AWS Terrain Tiles without keys. See [`.env.example`](.env.example) for optional imagery and terrain providers and the keys later milestones use.

A resort page draws the mountain in three looks, picked from the pill at the top right or with the keys 1, 2, and 3, and kept in the URL as `?view=wireframe` or `?view=alpine` (Tactical, the satellite look, has no parameter). Wireframe meshes the same AWS terrain tiles and draws contours from them with maplibre-contour. Alpine Art paints forests from OpenFreeMap's keyless OpenStreetMap landcover tiles.

In development, the sliders button under the compass on a resort page opens a map panel with a terrain exaggeration slider, an FPS readout, and the live camera pose.

## Scripts

All tasks run through Turborepo across every workspace.

| Command                       | What it does                                                |
| ----------------------------- | ----------------------------------------------------------- |
| `pnpm dev`                    | Next.js dev server for `apps/web`                           |
| `pnpm lint`                   | ESLint                                                      |
| `pnpm typecheck`              | `tsc --noEmit`                                              |
| `pnpm test`                   | Vitest                                                      |
| `pnpm build`                  | Production build                                            |
| `pnpm format`                 | Prettier                                                    |
| `pnpm db:generate`            | Write a migration after editing `packages/db/src/schema.ts` |
| `pnpm db:migrate`             | Apply checked-in migrations to `DATABASE_URL`               |
| `pnpm db:studio`              | Drizzle Studio against `DATABASE_URL`                       |
| `pnpm adapters:record <slug>` | Save a resort feed's raw response as a test fixture         |

## Database and cron

Neon Postgres through Drizzle. The schema and migrations live in `packages/db` (`src/schema.ts`, `drizzle/`). The scripts above read `DATABASE_URL` from the environment or `apps/web/.env.local`. Vercel builds run `db:migrate` before `next build` when `DATABASE_URL` is set, so each preview gets its own migrated Neon branch.

Scheduled ingestion goes through `GET /api/cron/<job>`, which requires `Authorization: Bearer $CRON_SECRET`. Every function exported from `apps/web/src/lib/cron/jobs/index.ts` is a job. Each run is logged to stdout as one `{"event":"cron_run",...}` JSON line and, when `DATABASE_URL` is set, also written as an `adapter_run` row. `/health` (JSON at `/api/health`) shows the app version, whether the cron route is reachable, database connectivity, and the latest run per job.

The app runs without a database: cron jobs still run and their results land in the Vercel function logs, and `/health` returns 200 with the database marked not configured. Setting `DATABASE_URL` turns persistence on with no code change. Jobs receive `db: null` in that mode.

Schedules are in `apps/web/vercel.json` as Vercel Schedules, sized for the Hobby plan (15-minute minimum interval, 5,000 runs a month). Times are Copper Mountain local (`America/Denver`):

| Job       | Cadence                                        |
| --------- | ---------------------------------------------- |
| `status`  | Every 15 minutes 06:00–17:59, hourly otherwise |
| `weather` | Hourly                                         |
| `snotel`  | Daily at 07:30                                 |
| `cams`    | Every 15 minutes 06:00–20:59                   |
| `prune`   | Daily at 03:45                                 |

146 runs a day, about 4,400 a month. OpenSkiData ingest and the HLS webcam grabs run in GitHub Actions, not here.

The schedule only sets how often `status` wakes up. Each tick, the job runs the resort adapters that are due: every 10 minutes between 06:00 and 18:00 resort local time and hourly otherwise, counted from each adapter's last row in `adapter_run`. On Hobby the 15-minute ticks cap Colorado at every 15 minutes, and resorts in other time zones get hourly polls during Denver's night. On Pro, replace both `status` schedules with one `*/10 * * * *` and every resort gets its own 10-minute daytime cadence.

`cams` works the same way: each tick it archives the cameras that are in civil daylight and due (10 minutes since their last row), so the 06:00–20:59 window only has to cover daylight in Colorado from November to April, and on Hobby the cadence is every 15 minutes. On Pro, `*/10 * * * *` gives every resort's cameras a 10-minute cadence in its own daylight.

## Live status

`GET /api/resorts/<slug>/status` returns the latest lift, trail, and snow report snapshot for any resort in the registry, with `observedAt`, `fetchedAt`, and `stale` (older than 30 minutes during the resort's operating hours). Resorts without an adapter answer with the same shape and `coverage: "none"`. Responses are cached at the edge for 60 seconds. `/health` lists each adapter with its last run, last success, and error. Writing an adapter is covered in [`packages/adapters/README.md`](packages/adapters/README.md).

## Weather and snow

The `weather` job pulls Open-Meteo hourly snowfall, snow depth, temperature, wind, precipitation, weather code, cloud cover, and freezing level at each resort's base, mid, and summit (168 hours back, 72 forward, with `elevation` set per point) into `weather_hourly`. Resorts without a registry `mid` point get one halfway between base and summit. Ten resorts share one Open-Meteo request, and 429s back off. For US resorts it also stores the NWS hourly forecast (`nws_hourly`) and the active alerts for the resort's forecast zone and county (`weather_alert`). The daily `snotel` job pulls 30 days of snow depth and SWE for the stations in each resort's `snotelStationIds` into `snotel_daily`. Each source writes its own `adapter_run` row (`open-meteo`, `nws`, `snotel`).

`GET /api/resorts/<slug>/weather` returns current conditions and the 240-hour series per point, SNOTEL observations, the NWS forecast, and alerts. Every object carrying numbers has a `source`. Responses are cached at the edge for 5 minutes.

Two one-off scripts keep the registry's weather fields current. Both need network access to the upstream APIs:

```bash
pnpm --filter @firstchair/weather snotel:map [--resort <slug>] [--check]  # nearest SNOTEL stations
pnpm --filter @firstchair/weather nws:resolve [--resort <slug>] [--force]  # cache NWS grid and zones
```

Until `nws:resolve` has run for a resort, the job looks its grid up once per warm function instance. Set `WEATHER_CONTACT` to an email to add it to the User-Agent that NWS asks for.

Run the integration tests locally against any Postgres whose role can create databases:

```bash
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres pnpm test
```

## Snow timeline

The bar along the bottom of a resort page scrubs and plays the 240-hour weather window: 7 days back and 72 hours forward. Behind the track is the hourly summit snowfall, with the forecast hatched; ticks and day labels are in the resort's time zone. Play runs at 1×, 4×, or 12× (12 hours a second, so the whole window in 20 seconds). Left and right step an hour anywhere on the page outside the map, and Shift steps six. With the track focused, Page Up and Page Down step a day, Home and End jump to the ends, and Space plays or pauses. The moment is kept in the URL as `?t=2026-11-28T15:00Z`, so `/r/copper-mountain?t=...` opens at that hour.

The terrain turns white with the snow the model says is on the ground at that moment. `depthAt(elevation, t)` in `packages/weather/src/snow.ts` sums the previous 7 days of Open-Meteo snowfall at base, mid, and summit and interpolates linearly by elevation. It is modeled accumulation, not measured depth: there is no melt, settling, or wind. The shading fades in from bare ground to full white at 45 cm, with per-pixel grain, and is lighter in the forecast. The readout shows 24-hour and 72-hour snowfall and the temperature at the summit as of the scrubbed moment.

The timeline's state lives in `timelineStore` (`apps/web/src/lib/timeline/store.ts`): `{ t, playing, speed, range }`. Webcam timelapses and Jarvis use it rather than the UI. `on("time" | "play" | "pause" | "speed" | "range", listener)` reports why the time changed (`scrub`, `step`, `play`, `url`, `api`, `range`), and `setTimelineTime` and `playTimeline` in `commands.ts` take ISO times and validate them for tool calls.

Without network access to Open-Meteo, seed a week of synthetic storms (heavier higher up) into a local database:

```bash
pnpm db:migrate && pnpm --filter @firstchair/web weather:seed [--resort <slug>] [--alert]
```

It also writes a made-up week of SNOTEL depths for the resort's stations and, for resorts with a recorded adapter fixture, that recorded snow report, so the Conditions panel has every row filled. `--alert` adds a synthetic Winter Storm Warning over the forecast storm for US resorts. It refuses a `DATABASE_URL` that isn't on localhost unless you pass `--yes`, and the next `weather` and `status` job runs replace the rows.

## Conditions

The Conditions panel in the left rail describes the timeline moment. New snow over 24 hours, 48 hours, and 7 days comes from the resort's snow report, with Open-Meteo's summit estimate in grey where the report is silent. Base depth from the report sits beside the nearest SNOTEL station's. The panel also shows season total, surface, and temperature and wind at base and summit, plus the freezing level. The next storm is the first 12 hours in the following 72 with more than 5 cm at the summit. A strip of daily snowfall, 7 days back and 3 ahead, shares the timeline's axis; clicking a day moves the timeline to its end. Every number carries its source. Report numbers only describe now, so a scrubbed moment shows the model and says so. NWS winter storm, wind, and avalanche alerts sit above the panel with a link to the issuing office; outside the US that section is left out. The unit toggle (in, °F, mph or cm, °C, km/h) is kept in local storage and defaults to imperial in the US and Canada; it applies to the panel only.

`GET /api/resorts/[slug]/conditions` composes the same document on the server for the present, in metric with a `units` field, for Jarvis's `get_conditions`. `ConditionsSchema` in `apps/web/src/lib/conditions/schema.ts` is its contract and the tests validate against it; the panel builds it in the browser with the same `composeConditions` from the weather and status it already polls.

## Wind

The Wind toggle in the left rail draws streaks drifting over the terrain from Open-Meteo's hourly wind at base, mid, and summit, at the timeline moment. Each streak's speed and direction come from its elevation, interpolated linearly between the three points, so summit streaks run faster and longer on a gusty day. Streaks turn amber from 40 km/h gusts and are fully amber at 65. They sit just above the drawn terrain and hide behind ridges. The layer is on unless the summit's sustained wind stays under 25 km/h all day (the resort's local day around `t`). Clicking the toggle overrides that with `?wind=on` or `?wind=off`, and clicking back to what auto would pick drops the parameter. The Summit wind rose on the right shows direction, speed, and gusts and turns with the map.

A lift is at risk of a wind hold when the gust at its top station's band beats its type's threshold. The band is the weather point nearest the top station's elevation, or the summit where OpenSkiData gives no elevation. The thresholds are in `apps/web/src/lib/wind/thresholds.ts`: gondola or tram 60 km/h, detachable chair 50, fixed-grip chair 55, surface 65. A chair counts as detachable when OSM tags it so, or, when untagged, when its name says Express, High-Speed, or Superchair or it seats six or more. Lifts at risk get a wind badge on their top station, in the Lifts panel, and on their details card. Within an hour of now, a lift the status feed reports open is not flagged. Risk is worked out at the nearest quarter hour.

The particles are animated entirely in the vertex shader (`apps/web/src/lib/map/wind-particles.ts`), so each frame costs one instanced draw and a uniform update. Ground heights come from a heightmap sampled from MapLibre's terrain when its tiles change, not on every frame. With reduced motion the streaks hold still. The synthetic seed above blows its storms too: gusts reach about 70 km/h at Copper's summit and 36 at the base at the peak, and about 32 at the summit on calm days.

## Cameras

Each camera in `packages/adapters/cameras/<slug>.json` stands on the map as a billboard at its position, with a wedge on the ground showing its bearing and field of view. Jpeg cameras show their latest frame, refreshed on the camera's `refreshSeconds`; other kinds show a glyph. Billboards grow with zoom, and below zoom 15 those that overlap fold into one with a `+n` count, which zooms in when clicked. Hovering shows the name and frame time. Clicking opens the camera's viewer beside its billboard, as do the Cams panel's rows, which fly there first. Tab walks the billboards, Enter opens one, and Escape closes it and puts the view back. The Cameras toggle in the left rail hides them and stops their refreshes. `MapHandle.showCamera(id)` opens a camera the same way, for Jarvis.

"Look through this cam" flies the map to the webcam's spot, 10 m above the higher of its registered elevation and the drawn ground, facing its bearing. The pitch frames its vertical field of view, worked out from the frame's aspect. Terrain exaggeration eases to 1 meanwhile, so ridgelines sit where the lens sees them. The camera's frame then fades in at half opacity over the matching part of the map. Escape or Back to map restores the previous view and exaggeration. Cameras without a bearing can't be looked through.

Frames reach the map through `GET /api/resorts/[slug]/cameras/[id]/frame`, because WebGL can't use a cross-origin image whose host sends no CORS headers. It fetches registry cameras only, by id, so it isn't an open proxy; it caps a frame at 4 MB and the host at 8 seconds and passes the host's Last-Modified as `x-frame-time`. In the browser, one request per camera is in flight at a time. Each frame is decoded at thumbnail size into one shared canvas atlas, and the decoded bitmap is closed straight away. A failed refresh keeps the last frame and retries on the next interval. So memory stays flat however long the map is open (`frame-refresher.test.ts` runs 30 minutes on fake timers, and `e2e/camera-billboards.spec.ts` checks the heap over six refreshes).

### Snapshot archive

Cameras marked `"archive": true` in the registry keep a frame every 10 minutes of civil daylight (sun above −6°, from the camera's latitude and longitude), so the viewer can show what the mountain looked like at the timeline's moment. Only Copper's Union Peak is on the allowlist so far; `archive` is only allowed on jpeg and HLS cameras. The `cams` cron fetches jpeg stills. HLS streams need ffmpeg, which a Vercel function doesn't have, so `.github/workflows/cams-hls.yml` runs the same job (`pnpm --filter @firstchair/web cams:hls`) for `kind: "hls"` cameras on a GitHub runner every 10 minutes of North American daylight, skipping the install while no HLS camera is archived. YouTube and iframe cameras are not archived.

A frame goes to a private Vercel Blob store at `cams/<slug>/<cameraId>/<YYYYMMDDTHHMMSSZ>.jpg`, with a `cam_snapshot` row holding its capture time (the host's Last-Modified when it is recent, otherwise the fetch time), size, and SHA-256. A frame whose hash matches the camera's previous one is not stored, so a frozen camera costs nothing. The daily `prune` job deletes frames and rows older than 14 days. Uploads stop for the rest of a rolling 30 days once `CAMS_BLOB_WRITE_BUDGET` (default 1,500) frames have been stored by both jobs together; each upload is one of Hobby's 2,000 monthly advanced Blob operations. Set it to `unlimited` on Pro.

`GET /api/cameras/<id>/frames?from=&to=` lists a camera's frames (ISO times; `to` defaults to now and `from` to 24 hours before it, clamped to the retention window) with the attribution to show on each. Frame URLs point at `/api/cameras/<id>/frames/<key>.jpg`, which streams the image from the private store for allowlisted cameras inside the retention window, with `Cross-Origin-Resource-Policy: same-origin` and `noindex`. Blob URLs never reach the browser, and no route serves frames to other sites.

In the viewer, once the timeline is more than 10 minutes in the past, the picture is the archived frame nearest `t` if one is within 30 minutes, labelled with its time and the camera's attribution; otherwise it stays live and says why (night, a gap, or a camera that isn't archived). Playing the timeline steps through the frames, decoding the next dozen ahead. The Last 24h slider under the picture scrubs the camera on its own without moving the timeline, until the timeline is scrubbed, stepped, or played, or Follow timeline is clicked.

Without camera hosts or a Blob token, seed a synthetic archive (three days of drawn frames every 10 minutes of daylight, stamped SYNTHETIC, with the snow of the synthetic weather) into the local frame store in `apps/web/.blob`:

```bash
pnpm --filter @firstchair/web cams:seed [--camera <id>] [--days 3]
```

To turn the archive on in production: create a **private** Blob store in the Vercel project (separate from the public geo store, since its usage counts against the same plan) and set its token as `CAMS_BLOB_READ_WRITE_TOKEN` in Vercel. For HLS cameras, add `DATABASE_URL` and `CAMS_BLOB_READ_WRITE_TOKEN` as GitHub Actions secrets. Until the token is set, every daytime `cams` run fails on `/health` with that message and stores nothing.

## Day planner

`packages/planner` answers "where should I ski, and in what order" for a resort, a moment, and a rider. It uses pure functions and no language model, so the same input always gives the same plan. Every weight and distance it uses is named in `packages/planner/src/weights.ts`.

- **Features.** Each run gets a mean elevation, aspect, average pitch, gladed flag, and grooming from its OpenSkiData geometry. Elevations come from the coordinates or, failing those, the elevation profile laid along the line. An area run takes its aspect from the plane that best fits its outline.
- **Graph.** The lift-run graph, built once per geo build and cached on the server, links each run to its serving lift: the nearest lift whose top is within 350 m of the run's top and no more than 40 m below it, among lifts riders can get to. It also links runs that start partway down other runs, the lift bottoms each run reaches, and lifts whose top is at another lift's bottom.
- **Scoring.** Each run is scored at the hour. Terms: fresh snow at its elevation over 24 hours; aspect against the sun, which bakes powder and softens spring snow; aspect against the 12-hour wind, which loads lee slopes, while gusts make open slopes worse; how well the difficulty fits the rider; grooming for groomer seekers; trees while it snows or the light is flat; and, before noon, distance from the base for riders avoiding crowds. A closed, held, or scheduled serving lift, a closed run, or a run above the rider's ability rules the run out before scoring.
- **Itinerary.** Zones are the open lifts with their runs, ranked by their best runs. The itinerary alternates lift and run steps. Each lap picks the descent from the current lift's top that scores best, counting the lift it ends at and where that lift leads. A descent can take connector runs onto the main run and down to a lift, and every connector must pass the same gates. Scores are worked out again every 15 minutes as the sun moves, and runs lose a little score each time they are repeated. Each step's reason names its two biggest score terms and the connectors.

`POST /api/resorts/[slug]/plan` takes `{ ability: "green" | "blue" | "black" | "expert", prefs?: { groomers, trees, steeps, park, avoidCrowds }, startTime?, hours? }`. `startTime` defaults to now and `hours` to 4. It returns `zones`, `itinerary`, `highlightFeatureIds`, rule-out counts, `notes` on missing inputs, and the compute time, which is also sent as a `Server-Timing` header. The plan uses the latest status feed and the stored hourly weather. Without either, it still plans and says so in `notes`. A resort with no published geo build answers 503.

The evals in `packages/planner/src/plan.test.ts` run four days on a made-up mountain: a powder day with the upper lift closed, a bluebird spring day, a windy day with holds, and early season. They check orderings, not exact scores. Without OpenSkiData, serve a Copper-sized synthetic geo build and point the app at it to time the route:

```bash
pnpm --filter @firstchair/web geo:synthetic   # serves http://localhost:4100/manifest.json
```

## Layout

```
apps/web            Next.js App Router app (UI, API routes, cron handlers)
packages/resorts    Ikon resort registry (JSON + types + helpers)
packages/adapters   Per-resort status and camera adapters, fixtures, tests
packages/geo        OpenSkiData ingest, GeoJSON filtering, PMTiles build
packages/weather    Open-Meteo, NWS, SNOTEL clients and normalizers
packages/planner    Day-planner scoring engine
packages/db         Drizzle schema and migrations
```

## Deployment

Hosted on Vercel with the GitHub integration: root directory `apps/web`, a preview deploy for every pull request, production on `main`.

Production URL: not linked yet.
