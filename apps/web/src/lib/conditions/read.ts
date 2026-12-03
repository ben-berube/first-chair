import type { ResortAdapter } from "@firstchair/adapters";
import type { Database } from "@firstchair/db";
import type { Resort } from "@firstchair/resorts";

import { getResortStatus } from "@/lib/status/read";
import { getResortWeather } from "@/lib/weather/read";

import { composeConditions } from "./compose";
import type { Conditions } from "./schema";

/** As fresh as the status API, the faster-moving of the two it reads. */
export const CONDITIONS_CACHE_CONTROL = "public, max-age=0, s-maxage=60";

/** `GET /api/resorts/[slug]/conditions`: the snow report, weather, SNOTEL, and alerts composed for now. */
export async function getResortConditions(input: {
  resort: Resort;
  adapter: ResortAdapter;
  db: Database | null;
  now: Date;
}): Promise<Conditions> {
  const [status, weather] = await Promise.all([getResortStatus(input), getResortWeather(input)]);
  const now = input.now.getTime();
  return composeConditions({ resort: input.resort, status, weather, at: now, now });
}
