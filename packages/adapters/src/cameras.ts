import { z } from "zod";

import arapahoeBasin from "../cameras/arapahoe-basin.json" with { type: "json" };
import copperMountain from "../cameras/copper-mountain.json" with { type: "json" };
import eldora from "../cameras/eldora.json" with { type: "json" };
import steamboat from "../cameras/steamboat.json" with { type: "json" };
import winterPark from "../cameras/winter-park.json" with { type: "json" };
import { inferCameraKind } from "./camera-kind.ts";
import { AdapterValidationError } from "./define.ts";
import { CameraSchema, type Camera } from "./schema.ts";

/** A registry entry: a camera plus how its position and bearing were chosen, for whoever checks them next. */
export const CameraEntrySchema = CameraSchema.extend({ placement: z.string().trim().min(1) });

function cameraFileSchema(slug: string) {
  return z.array(CameraEntrySchema).superRefine((cameras, ctx) => {
    const seen = new Set<string>();
    cameras.forEach((camera, i) => {
      const issue = (path: string, message: string) =>
        ctx.addIssue({ code: "custom", path: [i, path], message });
      if (camera.resortSlug !== slug) issue("resortSlug", `must be ${JSON.stringify(slug)}`);
      if (!camera.id.startsWith(`${slug}-`)) issue("id", `must start with "${slug}-"`);
      if (seen.has(camera.id)) issue("id", `duplicate id ${JSON.stringify(camera.id)}`);
      seen.add(camera.id);
      const inferred = inferCameraKind(camera.url);
      if (inferred && inferred !== camera.kind) {
        issue("kind", `the URL looks like ${inferred}, not ${camera.kind}`);
      }
      if ((camera.kind === "jpeg") !== (camera.refreshSeconds !== undefined)) {
        issue(
          "refreshSeconds",
          "a jpeg camera needs a refresh interval and nothing else takes one",
        );
      }
    });
  });
}

type CameraEntry = z.infer<typeof CameraEntrySchema>;

function withoutPlacement(entry: CameraEntry): Camera {
  const camera: Camera & { placement?: string } = { ...entry };
  delete camera.placement;
  return camera;
}

/** Validates one resort's `cameras/<slug>.json` and returns its cameras without the placement notes. */
export function parseCameraFile(slug: string, file: unknown): Camera[] {
  const result = cameraFileSchema(slug).safeParse(file);
  if (!result.success) throw new AdapterValidationError(slug, "cameras", result.error);
  return result.data.map(withoutPlacement);
}

/**
 * Hand-curated webcams by resort slug, in the order the panel lists them. Parsed when this module loads, so a camera
 * missing its position or attribution fails the tests and the build rather than reaching the page.
 */
const FILES: Record<string, unknown> = {
  "copper-mountain": copperMountain,
  "winter-park": winterPark,
  steamboat,
  "arapahoe-basin": arapahoeBasin,
  eldora,
};

const REGISTRY: ReadonlyMap<string, readonly Camera[]> = new Map(
  Object.entries(FILES).map(([slug, file]) => [slug, parseCameraFile(slug, file)]),
);

export const CAMERA_SLUGS = [...REGISTRY.keys()].sort();

/** A resort's cameras; empty for a resort with none catalogued. */
export function camerasFor(slug: string): readonly Camera[] {
  return REGISTRY.get(slug) ?? [];
}
