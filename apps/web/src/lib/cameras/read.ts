import type { Camera } from "@firstchair/adapters";
import { camerasFor } from "@firstchair/adapters/cameras";
import type { Resort } from "@firstchair/resorts";

/** The registry only changes with a deploy, so the edge can hold it for an hour. */
export const CAMERAS_CACHE_CONTROL = "public, max-age=300, s-maxage=3600";

export type ResortCamerasResponse = {
  resortSlug: string;
  /** The resort's own webcam page, for resorts with no cameras catalogued yet. */
  webcamsUrl: string | null;
  cameras: Camera[];
};

export function getResortCameras(resort: Resort): ResortCamerasResponse {
  return {
    resortSlug: resort.slug,
    webcamsUrl: resort.webcamsUrl ?? null,
    cameras: [...camerasFor(resort.slug)],
  };
}
