import { readFile } from "node:fs/promises";
import { join } from "node:path";

// deck.gl's TerrainLayer meshes DEM tiles in loaders.gl's terrain worker, which loaders.gl fetches from unpkg.com
// unless told otherwise. Serve it from the installed package, the same version the main bundle runs.
export const dynamic = "force-static";

export async function GET() {
  const source = await readFile(
    join(process.cwd(), "node_modules/@loaders.gl/terrain/dist/terrain-worker.js"),
    "utf8",
  );
  return new Response(source, {
    headers: {
      "Content-Type": "text/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=3600, must-revalidate",
    },
  });
}
