import type { ResortAdapter } from "../define.ts";
import { exampleHtmlAdapter } from "./html-page.ts";
import { exampleJsonAdapter } from "./json-feed.ts";

/** Templates with checked-in fixtures. Never registered, so the cron job never runs them. */
export const EXAMPLE_ADAPTERS: readonly ResortAdapter[] = [exampleJsonAdapter, exampleHtmlAdapter];

export { exampleHtmlAdapter, exampleJsonAdapter };
