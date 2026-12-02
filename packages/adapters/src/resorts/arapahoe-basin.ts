import { mtnPowderAdapter } from "./mtnpowder.ts";

/**
 * A-Basin publishes only a mid-mountain snow stake. Early in the season it opens a few runs off
 * Black Mountain Express and Lenawee; partial statuses such as "Lower Open" count as open and the
 * feed's own word stays in `raw`.
 */
export const arapahoeBasin = mtnPowderAdapter({
  slug: "arapahoe-basin",
  resortId: 93,
  timezone: "America/Denver",
});
