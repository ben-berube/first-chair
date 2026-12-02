import { mtnPowderAdapter } from "./mtnpowder.ts";

/** Lifts and trails by base area (Main Lodge, Canyon Lodge, Eagle Lodge), which become `zone`. */
export const mammothMountain = mtnPowderAdapter({
  slug: "mammoth-mountain",
  resortId: 60,
  timezone: "America/Los_Angeles",
  // Summer and non-ski areas share the feed; they are empty in winter but fill up in summer.
  skipAreas: [
    "On-Mountain Hiking Trails",
    "Golf Courses",
    "Bike Park",
    "Woolly's Adventure Summit",
  ],
});
