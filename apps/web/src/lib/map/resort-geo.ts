import {
  GeoManifestSchema,
  resortGeoUrl,
  type FeatureCollection,
  type GeoManifest,
  type SlimLiftProperties,
  type SlimRunProperties,
  type SlimSkiAreaProperties,
} from "@firstchair/geo";

type GeoLayers = {
  area: SlimSkiAreaProperties;
  runs: SlimRunProperties;
  lifts: SlimLiftProperties;
};
export type GeoLayer = keyof GeoLayers;
export type GeoLayerData<L extends GeoLayer> = FeatureCollection<GeoLayers[L]>;

/** Published by the daily OpenSkiData ingest (packages/geo). Unset means no resort geometry yet. */
export function geoManifestUrl(): string | undefined {
  const url = process.env.NEXT_PUBLIC_GEO_MANIFEST_URL;
  return url && url.trim() !== "" ? url.trim() : undefined;
}

export type GeoLoader = {
  manifest(): Promise<GeoManifest | null>;
  file<L extends GeoLayer>(slug: string, layer: L): Promise<GeoLayerData<L> | null>;
};

/**
 * Loads the manifest once and each resort file once. Every failure resolves to null: the terrain still renders,
 * just without the outline.
 */
export function createGeoLoader(
  manifestUrl: string | undefined,
  fetcher: typeof fetch = (...args) => fetch(...args),
): GeoLoader {
  let manifestPromise: Promise<GeoManifest | null> | undefined;
  const files = new Map<string, Promise<FeatureCollection<unknown> | null>>();

  const getJson = async (url: string): Promise<unknown> => {
    const res = await fetcher(url);
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    return res.json();
  };

  const manifest = () => {
    manifestPromise ??= manifestUrl
      ? getJson(manifestUrl)
          .then((json) => GeoManifestSchema.parse(json))
          .catch(() => null)
      : Promise.resolve(null);
    return manifestPromise;
  };

  const file = <L extends GeoLayer>(slug: string, name: L) => {
    const key = `${slug}/${name}`;
    let p = files.get(key);
    if (!p) {
      p = manifest().then(async (m) => {
        const path = m && resortGeoUrl(m, slug, name);
        if (!path || !manifestUrl) return null;
        try {
          // Local manifests have no baseUrl, so their paths resolve next to the manifest.
          const json = await getJson(new URL(path, manifestUrl).toString());
          return isFeatureCollection(json) ? json : null;
        } catch {
          return null;
        }
      });
      files.set(key, p);
    }
    // Each key always holds the layer named in it.
    return p as Promise<GeoLayerData<L> | null>;
  };

  return { manifest, file };
}

function isFeatureCollection(v: unknown): v is FeatureCollection<unknown> {
  return (
    typeof v === "object" &&
    v !== null &&
    (v as { type?: unknown }).type === "FeatureCollection" &&
    Array.isArray((v as { features?: unknown }).features)
  );
}

let shared: GeoLoader | undefined;

export function geoLoader(): GeoLoader {
  shared ??= createGeoLoader(geoManifestUrl());
  return shared;
}
