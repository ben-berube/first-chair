import { mtnPowderAdapter } from "./mtnpowder.ts";

/** Wild Blue Gondola reports its lower and upper sections as separate lifts. */
export const steamboat = mtnPowderAdapter({
  slug: "steamboat",
  resortId: 6,
  timezone: "America/Denver",
  skipAreas: ["Boundary Access Gates", "Snowshoe Trails", "Activities"],
});
