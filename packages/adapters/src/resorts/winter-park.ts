import { mtnPowderAdapter } from "./mtnpowder.ts";

/**
 * Winter Park and Mary Jane are one resort; the feed splits them, and Parsenn Bowl, the Cirque,
 * Vasquez Ridge, and Eagle Wind, into mountain areas, which become each item's `zone`.
 */
export const winterPark = mtnPowderAdapter({
  slug: "winter-park",
  resortId: 5,
  timezone: "America/Denver",
  // The feed's own lift total leaves out the Cirque snowcat sled and Wild Spur's mid-way station.
  skipLift: (lift) => lift.LiftType === "Sled" || /mid-?way station/i.test(lift.Name),
});
