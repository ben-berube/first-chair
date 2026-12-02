import { powdrAdapter } from "./powdr.ts";

/** The headline resort. Lifts and trails by sector, open acres summed the way coppercolorado.com does. */
export const copperMountain = powdrAdapter({
  slug: "copper-mountain",
  host: "api.coppercolorado.com",
  timezone: "America/Denver",
});
