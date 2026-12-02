import { powdrAdapter } from "./powdr.ts";

/** Same Powdr API as Copper. Its trail report also lists Nordic and uphill routes, which are left out. */
export const eldora = powdrAdapter({
  slug: "eldora",
  host: "api.eldora.com",
  timezone: "America/Denver",
});
