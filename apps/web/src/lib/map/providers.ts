export const IMAGERY_PROVIDERS = ["esri", "mapbox", "maptiler"] as const;
export const TERRAIN_PROVIDERS = ["aws", "mapbox", "maptiler"] as const;

export type ImageryProviderId = (typeof IMAGERY_PROVIDERS)[number];
export type TerrainProviderId = (typeof TERRAIN_PROVIDERS)[number];

export type RasterTileSource = {
  id: string;
  label: string;
  tiles: string[];
  tileSize: number;
  maxzoom: number;
  /** HTML, shown by MapLibre's attribution control. */
  attribution: string;
};

export type DemTileSource = RasterTileSource & { encoding: "terrarium" | "mapbox" };

export type MapProviders = {
  imagery: RasterTileSource;
  terrain: DemTileSource;
  /** Why a requested provider was not used, for the dev panel. */
  warnings: string[];
};

export type MapProviderEnv = {
  imagery?: string;
  terrain?: string;
  mapboxToken?: string;
  maptilerKey?: string;
};

const link = (href: string, text: string) =>
  `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;

const MAPBOX_ATTRIBUTION = `© ${link("https://www.mapbox.com/about/maps/", "Mapbox")} © ${link("https://www.openstreetmap.org/copyright", "OpenStreetMap")}`;
const MAPTILER_ATTRIBUTION = `© ${link("https://www.maptiler.com/copyright/", "MapTiler")} © ${link("https://www.openstreetmap.org/copyright", "OpenStreetMap contributors")}`;

/**
 * OpenStreetMap vector tiles from OpenFreeMap, keyless and global, for the alpine look's forest. Its `landcover`
 * layer has class `wood` for both `natural=wood` and `landuse=forest`.
 */
export const LANDCOVER_TILES = {
  url: "https://tiles.openfreemap.org/planet",
  attribution: `${link("https://openfreemap.org", "OpenFreeMap")} © ${link("https://www.openmaptiles.org/", "OpenMapTiles")} Data from ${link("https://www.openstreetmap.org/copyright", "OpenStreetMap")}`,
} as const;

/** Reads the public env vars. Each must be a literal `process.env.NEXT_PUBLIC_*` access so Next inlines it. */
export function mapProviderEnv(): MapProviderEnv {
  return {
    imagery: process.env.NEXT_PUBLIC_MAP_IMAGERY,
    terrain: process.env.NEXT_PUBLIC_MAP_TERRAIN,
    mapboxToken: process.env.NEXT_PUBLIC_MAPBOX_TOKEN,
    maptilerKey: process.env.NEXT_PUBLIC_MAPTILER_KEY,
  };
}

function imagerySource(id: ImageryProviderId, env: MapProviderEnv): RasterTileSource {
  switch (id) {
    case "esri":
      return {
        id,
        label: "Esri World Imagery",
        tiles: [
          "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        ],
        tileSize: 256,
        // Deeper zooms return "Map data not yet available" placeholders in many mountain regions; overzoom instead.
        maxzoom: 17,
        attribution: `Imagery © ${link("https://www.esri.com/", "Esri")}, Maxar, Earthstar Geographics, and the GIS User Community`,
      };
    case "mapbox":
      return {
        id,
        label: "Mapbox Satellite",
        tiles: [
          `https://api.mapbox.com/v4/mapbox.satellite/{z}/{x}/{y}@2x.jpg90?access_token=${env.mapboxToken ?? ""}`,
        ],
        tileSize: 256,
        maxzoom: 19,
        attribution: `${MAPBOX_ATTRIBUTION} © Maxar`,
      };
    case "maptiler":
      return {
        id,
        label: "MapTiler Satellite",
        tiles: [
          `https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=${env.maptilerKey ?? ""}`,
        ],
        tileSize: 512,
        maxzoom: 20,
        attribution: MAPTILER_ATTRIBUTION,
      };
    default: {
      const unreachable: never = id;
      throw new Error(`unknown imagery provider ${String(unreachable)}`);
    }
  }
}

function terrainSource(id: TerrainProviderId, env: MapProviderEnv): DemTileSource {
  switch (id) {
    case "aws":
      return {
        id,
        label: "AWS Terrain Tiles",
        tiles: ["https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"],
        tileSize: 256,
        maxzoom: 15,
        encoding: "terrarium",
        attribution: `Terrain: ${link("https://github.com/tilezen/joerd/blob/master/docs/attribution.md", "Mapzen Terrain Tiles")} on AWS Open Data (USGS, NASA SRTM, and others)`,
      };
    case "mapbox":
      return {
        id,
        label: "Mapbox Terrain DEM",
        tiles: [
          `https://api.mapbox.com/v4/mapbox.mapbox-terrain-dem-v1/{z}/{x}/{y}.pngraw?access_token=${env.mapboxToken ?? ""}`,
        ],
        tileSize: 512,
        maxzoom: 14,
        encoding: "mapbox",
        attribution: MAPBOX_ATTRIBUTION,
      };
    case "maptiler":
      return {
        id,
        label: "MapTiler Terrain",
        tiles: [
          `https://api.maptiler.com/tiles/terrain-rgb-v2/{z}/{x}/{y}.webp?key=${env.maptilerKey ?? ""}`,
        ],
        tileSize: 512,
        maxzoom: 14,
        encoding: "mapbox",
        attribution: MAPTILER_ATTRIBUTION,
      };
    default: {
      const unreachable: never = id;
      throw new Error(`unknown terrain provider ${String(unreachable)}`);
    }
  }
}

const has = (v: string | undefined): v is string => v !== undefined && v.trim() !== "";

function keyFor(id: ImageryProviderId | TerrainProviderId, env: MapProviderEnv): boolean {
  if (id === "mapbox") return has(env.mapboxToken);
  if (id === "maptiler") return has(env.maptilerKey);
  return true;
}

function pick<T extends ImageryProviderId | TerrainProviderId>(
  kind: string,
  requested: string | undefined,
  allowed: readonly T[],
  fallback: T,
  env: MapProviderEnv,
  warnings: string[],
): T {
  if (!has(requested)) return fallback;
  const id = requested.trim().toLowerCase() as T;
  if (!allowed.includes(id)) {
    warnings.push(`Unknown ${kind} provider "${requested}"; using ${fallback}.`);
    return fallback;
  }
  if (!keyFor(id, env)) {
    warnings.push(`${kind} provider "${id}" needs a key; using ${fallback}.`);
    return fallback;
  }
  return id;
}

/**
 * Picks tile sources from env. An explicit `NEXT_PUBLIC_MAP_IMAGERY` / `NEXT_PUBLIC_MAP_TERRAIN` wins when its key is
 * set. Otherwise a Mapbox token swaps in Mapbox imagery and DEM, and a MapTiler key swaps in MapTiler DEM. With no keys
 * the map runs on Esri World Imagery and AWS Terrain Tiles.
 */
export function resolveMapProviders(env: MapProviderEnv = {}): MapProviders {
  const warnings: string[] = [];
  const defaultImagery: ImageryProviderId = has(env.mapboxToken) ? "mapbox" : "esri";
  const defaultTerrain: TerrainProviderId = has(env.maptilerKey)
    ? "maptiler"
    : has(env.mapboxToken)
      ? "mapbox"
      : "aws";
  const imagery = pick("Imagery", env.imagery, IMAGERY_PROVIDERS, defaultImagery, env, warnings);
  const terrain = pick("Terrain", env.terrain, TERRAIN_PROVIDERS, defaultTerrain, env, warnings);
  return { imagery: imagerySource(imagery, env), terrain: terrainSource(terrain, env), warnings };
}
