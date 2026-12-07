import { z } from "zod";

export const LIFT_STATUSES = ["open", "closed", "hold", "scheduled", "unknown"] as const;
export const TRAIL_STATUSES = ["open", "closed", "groomed", "unknown"] as const;
export const TRAIL_DIFFICULTIES = [
  "green",
  "blue",
  "black",
  "double-black",
  "terrain-park",
] as const;
export const CAMERA_KINDS = ["jpeg", "mjpeg", "hls", "youtube", "iframe"] as const;

const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "must be lowercase kebab-case");
const sourceId = z.string().trim().min(1);
const name = z.string().trim().min(1);
const isoDateTime = z.iso.datetime({ offset: true });
/** Snowfall and depths are centimeters. */
const cm = z.number().nonnegative();
const count = z.number().int().nonnegative();
/** The resort's own area name, such as "Mary Jane" at Winter Park. */
const zone = z.string().trim().min(1).optional();
/** The upstream status string before normalization, kept for debugging the mapping. */
const raw = z.string().trim().min(1).optional();

export const LiftStatusSchema = z.strictObject({
  resortSlug: slug,
  sourceId,
  name,
  status: z.enum(LIFT_STATUSES),
  raw,
  zone,
  waitMinutes: z.number().int().nonnegative().optional(),
  hours: z.string().trim().min(1).optional(),
  observedAt: isoDateTime,
});

export const TrailStatusSchema = z.strictObject({
  resortSlug: slug,
  sourceId,
  name,
  status: z.enum(TRAIL_STATUSES),
  raw,
  zone,
  difficulty: z.enum(TRAIL_DIFFICULTIES).optional(),
  groomed: z.boolean().optional(),
  observedAt: isoDateTime,
});

export const SnowReportSchema = z.strictObject({
  resortSlug: slug,
  new24h: cm.optional(),
  new48h: cm.optional(),
  new7d: cm.optional(),
  baseDepth: cm.optional(),
  seasonTotal: cm.optional(),
  surface: z.string().trim().min(1).optional(),
  openTrails: count.optional(),
  totalTrails: count.optional(),
  openLifts: count.optional(),
  totalLifts: count.optional(),
  openAcres: z.number().nonnegative().optional(),
  observedAt: isoDateTime,
});

function rejectDuplicateIds(
  items: readonly { sourceId: string }[],
  key: "lifts" | "trails",
  ctx: z.RefinementCtx,
) {
  const seen = new Set<string>();
  items.forEach((item, i) => {
    if (seen.has(item.sourceId)) {
      ctx.addIssue({
        code: "custom",
        path: [key, i, "sourceId"],
        message: `duplicate sourceId ${JSON.stringify(item.sourceId)}`,
      });
    }
    seen.add(item.sourceId);
  });
}

/** What `fetchStatus` resolves to. `sourceId` is unique per resort within lifts and within trails. */
export const StatusResultSchema = z
  .strictObject({
    lifts: z.array(LiftStatusSchema),
    trails: z.array(TrailStatusSchema),
    snow: SnowReportSchema.optional(),
  })
  .superRefine((result, ctx) => {
    rejectDuplicateIds(result.lifts, "lifts", ctx);
    rejectDuplicateIds(result.trails, "trails", ctx);
  });

const lng = z.number().min(-180).max(180);
const lat = z.number().min(-90).max(90);

const httpsUrl = z.url({ protocol: /^https$/ });

export const CameraSchema = z.strictObject({
  id: slug,
  resortSlug: slug,
  name,
  kind: z.enum(CAMERA_KINDS),
  /** The exact source the resort's page loads: the still, the stream, the playlist, or the embed. */
  url: httpsUrl,
  /** Where the camera sits: longitude, latitude, and ground elevation in meters. */
  position: z.tuple([lng, lat, z.number()]),
  /** Compass degrees the camera faces. Left out for snow stake close-ups, which frame no view. */
  bearing: z.number().min(0).lt(360).optional(),
  /** Approximate horizontal field of view in degrees. */
  fov: z.number().positive().max(360).optional(),
  /** How often a still is replaced upstream. */
  refreshSeconds: z.number().int().positive().optional(),
  attribution: z.string().trim().min(1),
  /** The resort page the camera is published on, for the credit link and the "open on resort site" fallback. */
  attributionUrl: httpsUrl,
  /**
   * Allowlist for the snapshot archive: only cameras marked `true` are captured into Blob and offered as a timelapse.
   * Left out, the camera is live only. Jpeg and HLS cameras can be archived; the other kinds have no frame to grab.
   */
  archive: z.boolean().optional(),
});

/** Kinds the `cams` job can take a still from. */
export const ARCHIVABLE_CAMERA_KINDS = ["jpeg", "hls"] as const satisfies readonly CameraKind[];
export type ArchivableCameraKind = (typeof ARCHIVABLE_CAMERA_KINDS)[number];

export type LiftStatusValue = (typeof LIFT_STATUSES)[number];
export type TrailStatusValue = (typeof TRAIL_STATUSES)[number];
export type TrailDifficulty = (typeof TRAIL_DIFFICULTIES)[number];
export type CameraKind = (typeof CAMERA_KINDS)[number];
export type LiftStatus = z.infer<typeof LiftStatusSchema>;
export type TrailStatus = z.infer<typeof TrailStatusSchema>;
export type SnowReport = z.infer<typeof SnowReportSchema>;
export type StatusResult = z.infer<typeof StatusResultSchema>;
export type Camera = z.infer<typeof CameraSchema>;
