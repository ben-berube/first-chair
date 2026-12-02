import { mtnPowderAdapter } from "./mtnpowder.ts";

/** Lifts and trails by area (Moonbeam, Eagle Ridge, Solitude Canyon, Honeycomb Canyon, ...). */
export const solitude = mtnPowderAdapter({
  slug: "solitude",
  resortId: 65,
  timezone: "America/Denver",
  // The Nordic Center's cross-country tracks share the feed with the alpine terrain.
  skipAreas: ["Nordic"],
});
