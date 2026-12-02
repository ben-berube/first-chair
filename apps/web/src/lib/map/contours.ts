import mlcontour from "maplibre-contour";
import { addProtocol } from "maplibre-gl";

import type { DemTileSource } from "./providers";

/** `[minor, major]` meters between contours by zoom: 25 m and 100 m up close, sparser as the camera pulls back. */
export const CONTOUR_THRESHOLDS: Record<number, [number, number]> = {
  9: [200, 1000],
  11: [100, 500],
  12: [50, 250],
  13: [25, 100],
};

let registered: { dem: string; url: string } | null = null;

/**
 * The tile URL of contour lines traced from `dem` in a web worker, registered with MapLibre as a custom protocol on
 * first use. Browser only.
 */
export function contourTileUrl(dem: DemTileSource): string {
  const template = dem.tiles[0]!;
  if (registered?.dem === template) return registered.url;
  const source = new mlcontour.DemSource({
    url: template,
    encoding: dem.encoding,
    maxzoom: dem.maxzoom,
    worker: true,
  });
  source.setupMaplibre({
    addProtocol: addProtocol as Parameters<typeof source.setupMaplibre>[0]["addProtocol"],
  });
  const url = source.contourProtocolUrl({
    thresholds: CONTOUR_THRESHOLDS,
    elevationKey: "ele",
    levelKey: "level",
    contourLayer: "contours",
  });
  registered = { dem: template, url };
  return url;
}
