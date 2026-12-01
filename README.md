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

In development, the sliders button under the compass on a resort page opens a map panel with a terrain exaggeration slider, an FPS readout, and the live camera pose.

## Scripts

All tasks run through Turborepo across every workspace.

| Command          | What it does                      |
| ---------------- | --------------------------------- |
| `pnpm dev`       | Next.js dev server for `apps/web` |
| `pnpm lint`      | ESLint                            |
| `pnpm typecheck` | `tsc --noEmit`                    |
| `pnpm test`      | Vitest                            |
| `pnpm build`     | Production build                  |
| `pnpm format`    | Prettier                          |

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
