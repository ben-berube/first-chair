import { powdrAdapter } from "./powdr.ts";

/** Powdr's DOR API, as at Copper. Lifts and trails by sector (Gad Valley, Peruvian Gulch, Mineral Basin). */
export const snowbird = powdrAdapter({
  slug: "snowbird",
  host: "api.snowbird.com",
  timezone: "America/Denver",
});
