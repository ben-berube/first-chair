import { mtnPowderAdapter } from "./mtnpowder.ts";

/** The feed's peaks on the Alpine Meadows side of the Base to Base Gondola. */
const ALPINE_AREAS = new Set(["Summit Peak", "Scott/Lakeview Peak", "Sherwood Bowl"]);

/**
 * Palisades (Olympic Valley) and Alpine are one resort and one feed (resortId 61); the separate
 * "Alpine Meadows Legacy" feed (62) carries no lifts or trails. Each peak's lifts and trails get
 * `zone` "Palisades" or "Alpine".
 */
export const palisadesTahoe = mtnPowderAdapter({
  slug: "palisades-tahoe",
  resortId: 61,
  timezone: "America/Los_Angeles",
  zone: (area) => (ALPINE_AREAS.has(area) ? "Alpine" : "Palisades"),
});
