import { readFile } from "node:fs/promises";
import { join } from "node:path";

// MapLibre locates its worker next to its own bundle, which a Next chunk URL breaks. Serve it from a fixed path
// instead, read from the installed package at build time so it always matches the main bundle's version.
export const dynamic = "force-static";

export async function GET() {
  const source = await readFile(
    join(process.cwd(), "node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs"),
    "utf8",
  );
  return new Response(source, {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=3600, must-revalidate",
    },
  });
}
