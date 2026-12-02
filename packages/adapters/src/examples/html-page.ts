import { defineAdapter } from "../define.ts";
import { cleanText } from "../html.ts";
import { toDifficulty, toLiftStatus, toTrailStatus } from "../normalize.ts";

// A template for resorts that only publish an HTML status page. Prefer the JSON endpoint the page
// fetches when there is one; scrape with selectors only when there isn't.

export const exampleHtmlAdapter = defineAdapter({
  slug: "example-html",
  source: { url: "https://www.example.com/mountain/lift-status", format: "html" },
  parse($) {
    const updated = $("[data-updated]").attr("data-updated");
    const lifts = $("table.lifts tbody tr")
      .toArray()
      .map((row) => ({
        sourceId: $(row).attr("data-id") ?? cleanText($(row).find(".name").text()),
        name: cleanText($(row).find(".name").text()),
        status: toLiftStatus($(row).find(".status").text()),
      }));
    const trails = $("table.trails tbody tr")
      .toArray()
      .map((row) => ({
        sourceId: $(row).attr("data-id") ?? cleanText($(row).find(".name").text()),
        name: cleanText($(row).find(".name").text()),
        status: toTrailStatus($(row).find(".status").text()),
        difficulty: toDifficulty($(row).find(".difficulty").attr("title")),
      }));
    return { observedAt: updated, lifts, trails };
  },
});
