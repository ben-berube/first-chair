import { z } from "zod";

export const TIERS = ["unlimited", "seven-day", "bonus"] as const;

/** [west, south, east, north] in degrees. Coarse national extents, used to catch swapped or mistyped coordinates. */
export const COUNTRY_BOUNDS = {
  AD: [1.4, 42.4, 1.8, 42.7],
  AT: [9.5, 46.4, 17.2, 49.0],
  AU: [112.9, -43.7, 153.7, -10.6],
  CA: [-141.0, 41.7, -52.6, 83.1],
  CH: [5.9, 45.8, 10.5, 47.8],
  CL: [-75.7, -56.0, -66.4, -17.5],
  CN: [73.5, 18.2, 134.8, 53.6],
  FR: [-5.2, 41.3, 9.6, 51.1],
  IT: [6.6, 35.5, 18.6, 47.1],
  JP: [122.9, 24.0, 154.0, 45.6],
  KR: [124.6, 33.1, 131.9, 38.6],
  NZ: [166.4, -47.3, 178.6, -34.4],
  US: [-179.2, 18.9, -66.9, 71.4],
} as const satisfies Record<string, readonly [number, number, number, number]>;

export type CountryCode = keyof typeof COUNTRY_BOUNDS;

const COUNTRY_CODES = Object.keys(COUNTRY_BOUNDS) as [CountryCode, ...CountryCode[]];

const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "must be lowercase kebab-case");
const ikonCode = z.string().regex(/^[A-Z0-9]+(-[A-Z0-9]+)?$/, "must look like COP or ASN-AJAX");
const httpsUrl = z.url({ protocol: /^https$/ });
const lng = z.number().min(-180).max(180);
const lat = z.number().min(-90).max(90);
const meters = z.number().int().min(-500).max(9000);

export const LngLatSchema = z.tuple([lng, lat]);
export const LngLatElevSchema = z.tuple([lng, lat, meters]);

export const TimezoneSchema = z
  .string()
  .regex(/^[A-Z][A-Za-z_]+(\/[A-Za-z_+-]+)+$/, "must be an IANA zone like America/Denver")
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "unknown IANA timezone");

export const CameraPoseSchema = z.strictObject({
  center: LngLatSchema,
  zoom: z.number().min(0).max(22),
  pitch: z.number().min(0).max(85),
  bearing: z.number().min(0).lt(360),
});

/** NWS forecast grid and alert zones for a US resort, resolved once from `api.weather.gov/points`. */
export const NwsGridSchema = z.strictObject({
  gridId: z.string().regex(/^[A-Z]{3}$/, "must be a forecast office like BOU"),
  gridX: z.number().int().min(0),
  gridY: z.number().int().min(0),
  forecastZone: z.string().regex(/^[A-Z]{2}Z\d{3}$/, "must be a forecast zone like COZ034"),
  county: z.string().regex(/^[A-Z]{2}C\d{3}$/, "must be a county zone like COC117"),
});

/** NRCS AWDB station triplet, e.g. `415:CO:SNTL`. */
export const SnotelTripletSchema = z
  .string()
  .regex(/^\d+:[A-Z]{2}:SNTL$/, "must be a SNOTEL station triplet like 415:CO:SNTL");

export const ResortSchema = z
  .strictObject({
    slug,
    name: z.string().min(1),
    tier: z.enum(TIERS),
    group: slug.optional(),
    ikonCode: ikonCode.optional(),
    country: z.enum(COUNTRY_CODES),
    region: z.string().min(1),
    timezone: TimezoneSchema,
    center: LngLatSchema,
    elevation: z.strictObject({ base: meters, summit: meters }),
    website: httpsUrl,
    statusUrl: httpsUrl.optional(),
    snowReportUrl: httpsUrl.optional(),
    webcamsUrl: httpsUrl.optional(),
    openSkiData: z.strictObject({
      skiAreaIds: z.array(z.string().min(1)),
      wikidataId: z
        .string()
        .regex(/^Q\d+$/)
        .optional(),
      osmIds: z.array(z.string().min(1)).optional(),
    }),
    camera: CameraPoseSchema,
    weatherPoints: z.strictObject({
      base: LngLatElevSchema,
      mid: LngLatElevSchema.optional(),
      summit: LngLatElevSchema,
    }),
    snotelStationIds: z.array(SnotelTripletSchema).max(3).optional(),
    nws: NwsGridSchema.optional(),
  })
  .superRefine((r, ctx) => {
    if (r.elevation.base >= r.elevation.summit) {
      ctx.addIssue({ code: "custom", path: ["elevation"], message: "base must be below summit" });
    }
    if (r.country !== "US") {
      if (r.nws)
        ctx.addIssue({ code: "custom", path: ["nws"], message: "NWS covers US resorts only" });
      if (r.snotelStationIds?.length) {
        ctx.addIssue({
          code: "custom",
          path: ["snotelStationIds"],
          message: "SNOTEL covers US resorts only",
        });
      }
    }
    const points: [string[], readonly number[]][] = [
      [["center"], r.center],
      [["camera", "center"], r.camera.center],
      [["weatherPoints", "base"], r.weatherPoints.base],
      [["weatherPoints", "summit"], r.weatherPoints.summit],
    ];
    if (r.weatherPoints.mid) points.push([["weatherPoints", "mid"], r.weatherPoints.mid]);
    const [west, south, east, north] = COUNTRY_BOUNDS[r.country];
    for (const [path, [x, y]] of points) {
      if (x === undefined || y === undefined) continue;
      if (x < west || x > east || y < south || y > north) {
        ctx.addIssue({
          code: "custom",
          path,
          message: `[${x}, ${y}] is outside the ${r.country} bounding box`,
        });
      }
    }
  });

export const ResortGroupSchema = z.strictObject({
  name: z.string().min(1),
  ikonCode: ikonCode.optional(),
});

export const RegistrySchema = z
  .strictObject({
    groups: z.record(slug, ResortGroupSchema),
    resorts: z.array(ResortSchema).min(1),
  })
  .superRefine(({ groups, resorts }, ctx) => {
    const seen = new Map<string, number>();
    const seenIkon = new Map<string, number>();
    resorts.forEach((r, i) => {
      const prev = seen.get(r.slug);
      if (prev !== undefined) {
        ctx.addIssue({
          code: "custom",
          path: ["resorts", i, "slug"],
          message: `duplicate slug "${r.slug}" (also at index ${prev})`,
        });
      } else {
        seen.set(r.slug, i);
      }
      if (r.ikonCode) {
        const prevIkon = seenIkon.get(r.ikonCode);
        if (prevIkon !== undefined) {
          ctx.addIssue({
            code: "custom",
            path: ["resorts", i, "ikonCode"],
            message: `duplicate ikonCode "${r.ikonCode}" (also at index ${prevIkon})`,
          });
        } else {
          seenIkon.set(r.ikonCode, i);
        }
      }
      if (r.group !== undefined && !(r.group in groups)) {
        ctx.addIssue({
          code: "custom",
          path: ["resorts", i, "group"],
          message: `unknown group "${r.group}"`,
        });
      }
    });
    for (const id of Object.keys(groups)) {
      const members = resorts.filter((r) => r.group === id);
      if (members.length < 2) {
        ctx.addIssue({
          code: "custom",
          path: ["groups", id],
          message: "a group needs at least two resorts",
        });
      }
      if (new Set(members.map((r) => r.tier)).size > 1) {
        ctx.addIssue({
          code: "custom",
          path: ["groups", id],
          message: "all resorts in a group must share a tier",
        });
      }
      if (seen.has(id)) {
        ctx.addIssue({
          code: "custom",
          path: ["groups", id],
          message: "group id collides with a resort slug",
        });
      }
    }
  });

export type Tier = (typeof TIERS)[number];
export type LngLat = z.infer<typeof LngLatSchema>;
export type LngLatElev = z.infer<typeof LngLatElevSchema>;
export type CameraPose = z.infer<typeof CameraPoseSchema>;
export type NwsGrid = z.infer<typeof NwsGridSchema>;
export type Resort = z.infer<typeof ResortSchema>;
export type ResortGroup = z.infer<typeof ResortGroupSchema>;
export type Registry = z.infer<typeof RegistrySchema>;
