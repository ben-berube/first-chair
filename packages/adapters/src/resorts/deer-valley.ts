import { mtnPowderAdapter } from "./mtnpowder.ts";

/** Lifts and trails by peak, including the Expanded Excellence terrain around East Village. */
export const deerValley = mtnPowderAdapter({
  slug: "deer-valley",
  resortId: 49,
  timezone: "America/Denver",
  // The feed's own lift total leaves out the East Village Gondola's mid station.
  skipLift: (lift) => /mid[- ]?station/i.test(lift.Name),
});
