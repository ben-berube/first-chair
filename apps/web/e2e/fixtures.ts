import type { Page, Route } from "@playwright/test";

import type { Resort } from "@firstchair/resorts/schema";
import { OPEN_METEO_SOURCE, PAST_HOURS, weatherPointsFor } from "@firstchair/weather";
import { syntheticStormSeries } from "@firstchair/weather/testing";

import type { ResortStatusResponse } from "../src/lib/status/read";
import type { ResortWeatherResponse, WeatherHour } from "../src/lib/weather/read";

/** Built into the dev server by playwright.config.ts; every request to it is answered here. */
export const GEO_ORIGIN = "https://geo.firstchair.test";

type Lng = number;
type Lat = number;
type Point = [Lng, Lat, number];

const lift = (osmId: string, name: string, bottom: Point, top: Point) => ({
  type: "Feature",
  geometry: { type: "LineString", coordinates: [bottom, top] },
  properties: {
    type: "lift",
    id: `ski-${osmId}`,
    name,
    ref: null,
    liftType: "chair_lift",
    status: "operating",
    sources: [{ type: "openstreetmap", id: osmId }],
    skiAreaIds: ["area"],
    stations: [bottom, top].map((p) => ({ geometry: { type: "Point", coordinates: p } })),
  },
});

const run = (osmId: string, name: string, difficulty: string, from: Point, to: Point) => ({
  type: "Feature",
  geometry: { type: "LineString", coordinates: [from, to] },
  properties: {
    type: "run",
    id: `ski-${osmId}`,
    name,
    uses: ["downhill"],
    difficulty,
    difficultyConvention: "north_america",
    status: "operating",
    sources: [{ type: "openstreetmap", id: osmId }],
    skiAreaIds: ["area"],
  },
});

const collection = (features: unknown[]) => ({ type: "FeatureCollection", features });

/** OpenSkiData ids are Copper's real ones, from packages/adapters/fixtures/copper-mountain/openskidata.json. */
const GEO: Record<string, { lifts: unknown; runs: unknown }> = {
  "copper-mountain": {
    lifts: collection([
      lift("way/48031627", "American Eagle", [-106.152, 39.499, 2970], [-106.157, 39.483, 3420]),
      lift("way/55654981", "Super Bee", [-106.146, 39.497, 2975], [-106.151, 39.474, 3640]),
      lift("way/31533331", "Storm King", [-106.165, 39.468, 3500], [-106.168, 39.458, 3750]),
    ]),
    runs: collection([
      run("way/100", "Bouncer", "easy", [-106.149, 39.485, 3300], [-106.147, 39.497, 2980]),
      run(
        "way/101",
        "Andy's Encore",
        "advanced",
        [-106.156, 39.481, 3400],
        [-106.154, 39.495, 3000],
      ),
    ]),
  },
  "winter-park": {
    lifts: collection([
      lift("way/900001", "Panoramic Express", [-105.775, 39.866, 3300], [-105.784, 39.86, 3670]),
      lift("way/900002", "Zephyr Express", [-105.762, 39.886, 2750], [-105.77, 39.871, 3300]),
    ]),
    runs: collection([
      run(
        "way/900100",
        "Cranmer",
        "intermediate",
        [-105.768, 39.873, 3250],
        [-105.763, 39.884, 2780],
      ),
    ]),
  },
};

const MANIFEST = {
  version: 1,
  build: "e2e",
  generatedAt: "2026-12-01T00:00:00.000Z",
  baseUrl: null,
  source: {
    builtAt: "2026-12-01T00:00:00.000Z",
    osmDataTimestamp: null,
    downloadedAt: "2026-12-01T00:00:00.000Z",
  },
  attribution: "© OpenStreetMap contributors (ODbL), OpenSkiMap",
  resorts: Object.fromEntries(
    Object.keys(GEO).map((slug) => [
      slug,
      {
        build: "e2e",
        skiAreaIds: ["area"],
        runs: 0,
        lifts: 0,
        files: {
          area: `geo/e2e/${slug}/area.geojson`,
          runs: `geo/e2e/${slug}/runs.geojson`,
          lifts: `geo/e2e/${slug}/lifts.geojson`,
          summary: `geo/e2e/${slug}/summary.json`,
        },
      },
    ]),
  ),
};

const json = (route: Route, body: unknown) =>
  route.fulfill({
    status: 200,
    contentType: "application/json",
    headers: { "access-control-allow-origin": "*" },
    body: JSON.stringify(body),
  });

/** Serves the manifest and each resort's runs and lifts from GEO_ORIGIN. */
export async function mockGeo(page: Page) {
  await page.route(`${GEO_ORIGIN}/**`, (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/manifest.json") return json(route, MANIFEST);
    const [, , , slug, file] = path.split("/");
    const geo = slug ? GEO[slug] : undefined;
    if (geo && file === "lifts.geojson") return json(route, geo.lifts);
    if (geo && file === "runs.geojson") return json(route, geo.runs);
    return json(route, collection([]));
  });
}

/** Terrain and imagery tiles aren't under test; answering them empty keeps the run offline and quick. */
export async function blockTiles(page: Page) {
  await page.route(/\.(png|jpe?g|webp|pbf)(\?.*)?$|\/tile\/\d+\/\d+\/\d+/, (route) =>
    route.fulfill({ status: 404, body: "" }),
  );
}

/** `next dev` puts its badge in the bottom-left corner, over the timeline's play button. */
export async function hideDevOverlay(page: Page) {
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => {
      const style = document.createElement("style");
      style.textContent = "nextjs-portal { display: none !important; }";
      document.head.append(style);
    });
  });
}

/** 10:00 in Denver on a December morning: inside operating hours. */
export const NOW = new Date("2026-12-01T17:00:00.000Z");
export const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

type Lift = ResortStatusResponse["lifts"][number];
type Trail = ResortStatusResponse["trails"][number];

const feedLift = (
  slug: string,
  name: string,
  status: Lift["status"],
  featureId: string | null,
  extra: Partial<Lift> = {},
): Lift => ({
  resortSlug: slug,
  sourceId: name.toLowerCase().replaceAll(" ", "-"),
  name,
  status,
  ...(featureId ? { featureId, featureIds: [featureId] } : { featureIds: [] }),
  observedAt: minutesAgo(4),
  ...extra,
});

const feedTrail = (
  slug: string,
  name: string,
  status: Trail["status"],
  featureId: string,
): Trail => ({
  resortSlug: slug,
  sourceId: name.toLowerCase().replaceAll(" ", "-"),
  name,
  status,
  featureId,
  featureIds: [featureId],
  observedAt: minutesAgo(4),
});

export function copperStatus(observedMinutesAgo = 4): ResortStatusResponse {
  const slug = "copper-mountain";
  return {
    resortSlug: slug,
    coverage: "live",
    lifts: [
      feedLift(slug, "American Eagle", "open", "way/48031627", { waitMinutes: 5 }),
      feedLift(slug, "Super Bee", "hold", "way/55654981", { raw: "Wind Hold" }),
      feedLift(slug, "Storm King", "closed", "way/31533331"),
      feedLift(slug, "Rugrat Carpet", "open", null),
    ],
    trails: [
      feedTrail(slug, "Bouncer", "groomed", "way/100"),
      feedTrail(slug, "Andy's Encore", "closed", "way/101"),
    ],
    snow: {
      resortSlug: slug,
      new24h: 15.2,
      baseDepth: 86,
      openAcres: 1210,
      observedAt: minutesAgo(observedMinutesAgo + 30),
    },
    observedAt: minutesAgo(observedMinutesAgo),
    fetchedAt: minutesAgo(2),
    stale: false,
  };
}

export function winterParkStatus(): ResortStatusResponse {
  const slug = "winter-park";
  return {
    resortSlug: slug,
    coverage: "live",
    lifts: [
      feedLift(slug, "Panoramic Express", "open", "way/900001"),
      feedLift(slug, "Zephyr Express", "closed", "way/900002"),
    ],
    trails: [feedTrail(slug, "Cranmer", "open", "way/900100")],
    snow: { resortSlug: slug, new24h: 5, baseDepth: 102, observedAt: minutesAgo(10) },
    observedAt: minutesAgo(10),
    fetchedAt: minutesAgo(2),
    stale: false,
  };
}

export function uncoveredStatus(slug: string): ResortStatusResponse {
  return {
    resortSlug: slug,
    coverage: "none",
    lifts: [],
    trails: [],
    snow: null,
    observedAt: null,
    fetchedAt: null,
    stale: false,
  };
}

/** Answers the status API from `bySlug`, which a test may change between polls. Returns the requested slugs. */
export async function mockStatus(
  page: Page,
  bySlug: Record<string, () => ResortStatusResponse>,
): Promise<string[]> {
  const requested: string[] = [];
  await page.route("**/api/resorts/*/status", (route) => {
    const slug = new URL(route.request().url()).pathname.split("/")[3]!;
    requested.push(slug);
    const make = bySlug[slug];
    return make ? json(route, make()) : route.fulfill({ status: 404, body: "{}" });
  });
  return requested;
}

const HOUR_MS = 60 * 60 * 1000;

/** From packages/resorts/data/resorts.json, which Playwright's loader can't import. */
const WEATHER_POINTS: Record<string, Resort["weatherPoints"]> = {
  "copper-mountain": { base: [-106.146, 39.49878, 2960], summit: [-106.15693, 39.47177, 3753] },
};

/**
 * The weather API's answer for a resort from the synthetic storm series: a 30-hour storm that starts 110 hours
 * before `now`, flurries a day before, and a storm 20 hours into the forecast, each heavier higher up.
 */
export function syntheticWeather(slug: string, now = NOW): ResortWeatherResponse {
  const weatherPoints = WEATHER_POINTS[slug];
  if (!weatherPoints) throw new Error(`no weather points for ${slug}`);
  const specs = weatherPointsFor({ weatherPoints });
  const current = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
  const series = syntheticStormSeries({ now, points: specs });
  return {
    resortSlug: slug,
    window: {
      from: new Date(current - PAST_HOURS * HOUR_MS).toISOString(),
      to: new Date(series[0]!.hours.at(-1)!.ts).toISOString(),
    },
    points: series.map(({ point, elevationM, hours }) => {
      const spec = specs.find((s) => s.point === point)!;
      const hourly = hours.map((h): WeatherHour => ({
        ts: h.ts.toISOString(),
        isForecast: h.ts.getTime() > current,
        temperatureC: h.temperatureC,
        snowfallCm: h.snowfallCm,
        snowDepthCm: h.snowDepthCm,
        precipitationMm: h.precipitationMm,
        windSpeedKmh: h.windSpeedKmh,
        windGustsKmh: h.windGustsKmh,
        windDirectionDeg: h.windDirectionDeg,
        weatherCode: h.weatherCode,
        cloudCoverPct: h.cloudCoverPct,
        freezingLevelM: h.freezingLevelM,
        source: OPEN_METEO_SOURCE,
      }));
      return {
        point,
        lngLat: [spec.lng, spec.lat],
        elevationM,
        source: spec.derived ? "derived" : "registry",
        current: hourly[PAST_HOURS] ?? null,
        hourly,
      };
    }),
    snotel: [],
    nwsForecast: [],
    alerts: [],
    fetchedAt: now.toISOString(),
  };
}

/** Answers the weather API from `bySlug`; other resorts get an empty, never-fetched answer. */
export async function mockWeather(page: Page, bySlug: Record<string, () => ResortWeatherResponse>) {
  await page.route("**/api/resorts/*/weather", (route) => {
    const slug = new URL(route.request().url()).pathname.split("/")[3]!;
    const make = bySlug[slug];
    return make
      ? json(route, make())
      : json(route, {
          resortSlug: slug,
          window: { from: NOW.toISOString(), to: NOW.toISOString() },
          points: [],
          snotel: [],
          nwsForecast: [],
          alerts: [],
          fetchedAt: null,
        } satisfies ResortWeatherResponse);
  });
}
