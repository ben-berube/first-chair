import { getAdapter } from "@firstchair/adapters";
import { getDb, isDatabaseConfigured } from "@firstchair/db";
import {
  MAX_HOURS,
  planDay,
  type PlannerStatus,
  type WeatherPointInput,
} from "@firstchair/planner";
import { getResort } from "@firstchair/resorts";
import { z } from "zod";

import { geoLoader } from "@/lib/map/resort-geo";
import {
  cachedPlannerGeometry,
  plannerResort,
  plannerStatus,
  plannerWeather,
} from "@/lib/plan/input";
import { getResortStatus } from "@/lib/status/read";
import { getResortWeather } from "@/lib/weather/read";

export const dynamic = "force-dynamic";

const HOUR_MS = 60 * 60 * 1000;
/** Start times further out than the stored forecast reaches would plan on no weather at all. */
const MAX_LEAD_HOURS = 72;

const PlanRequestSchema = z.strictObject({
  ability: z.enum(["green", "blue", "black", "expert"]),
  prefs: z
    .strictObject({
      groomers: z.boolean().default(false),
      trees: z.boolean().default(false),
      steeps: z.boolean().default(false),
      park: z.boolean().default(false),
      avoidCrowds: z.boolean().default(false),
    })
    .prefault({}),
  /** Defaults to now. */
  startTime: z.iso.datetime({ offset: true }).optional(),
  hours: z.number().positive().max(MAX_HOURS).default(4),
});

export type PlanRequest = z.input<typeof PlanRequestSchema>;

const NO_STORE = { "cache-control": "no-store" };

/** `POST /api/resorts/[slug]/plan`: zones, an itinerary, and the feature ids to highlight for one rider. */
export async function POST(request: Request, ctx: RouteContext<"/api/resorts/[slug]/plan">) {
  const started = performance.now();
  const { slug } = await ctx.params;
  const resort = getResort(slug);
  if (!resort) {
    return Response.json({ error: `unknown resort: ${slug}` }, { status: 404, headers: NO_STORE });
  }

  const parsed = PlanRequestSchema.safeParse(await request.json().catch(() => undefined));
  if (!parsed.success) {
    return Response.json(
      { error: "invalid plan request", issues: z.flattenError(parsed.error).fieldErrors },
      { status: 400, headers: NO_STORE },
    );
  }
  const body = parsed.data;
  const now = new Date();
  const start = body.startTime ? new Date(body.startTime) : now;
  if (start.getTime() > now.getTime() + MAX_LEAD_HOURS * HOUR_MS) {
    return Response.json(
      { error: `startTime must be within ${MAX_LEAD_HOURS} hours from now` },
      { status: 400, headers: NO_STORE },
    );
  }

  const loader = geoLoader();
  const [runs, lifts] = await Promise.all([loader.file(slug, "runs"), loader.file(slug, "lifts")]);
  if (!runs || !lifts) {
    return Response.json(
      { error: "no trail map for this resort yet" },
      { status: 503, headers: NO_STORE },
    );
  }
  const geometry = cachedPlannerGeometry(resort, { runs, lifts });

  const db = isDatabaseConfigured() ? getDb() : null;
  // A plan without live status or weather is still a plan; the planner says what it went without.
  const [status, weather] = await Promise.all([
    getResortStatus({ resort, adapter: getAdapter(slug), db, now })
      .then((s): PlannerStatus => plannerStatus(s, geometry.index))
      .catch((err: unknown): PlannerStatus => {
        console.error(`[plan] reading status for ${slug} failed`, err);
        return { lifts: {}, runs: {} };
      }),
    getResortWeather({ resort, db, now: start })
      .then(plannerWeather)
      .catch((err: unknown): WeatherPointInput[] => {
        console.error(`[plan] reading weather for ${slug} failed`, err);
        return [];
      }),
  ]);

  const planStarted = performance.now();
  const plan = planDay({
    resort: plannerResort(resort),
    runs: geometry.runs,
    lifts: geometry.lifts,
    graph: geometry.graph,
    status,
    weather,
    rider: { ability: body.ability, prefs: body.prefs, startTime: start, hours: body.hours },
  });
  const planMs = performance.now() - planStarted;

  return Response.json(
    {
      resortSlug: plan.resortSlug,
      startTime: plan.startTime,
      endTime: plan.endTime,
      zones: plan.zones,
      itinerary: plan.itinerary,
      highlightFeatureIds: plan.highlightFeatureIds,
      gated: plan.gated,
      notes: plan.notes,
      computeMs: Math.round(planMs * 10) / 10,
    },
    {
      headers: {
        ...NO_STORE,
        "server-timing": `plan;dur=${planMs.toFixed(1)}, total;dur=${(performance.now() - started).toFixed(1)}`,
      },
    },
  );
}
