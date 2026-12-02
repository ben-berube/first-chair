import { load, type CheerioAPI } from "cheerio/slim";

export type { CheerioAPI };

/**
 * Parses a status page for selector-based scraping. The slim build (htmlparser2, no parse5 or
 * undici) is plenty for resort pages and keeps the serverless bundle small.
 */
export function loadHtml(html: string): CheerioAPI {
  return load(html);
}

/** Text content with runs of whitespace collapsed, as most status pages need. */
export function cleanText(text: string | undefined | null): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}
