import { reportPalAdapter } from "./reportpal.ts";

/** Lifts, trails, and terrain parks by lift area (Swift Current Area, Lone Peak Area, ...). */
export const bigSky = reportPalAdapter({
  slug: "big-sky",
  host: "www.bigskyresort.com",
  resortName: "bs",
});
