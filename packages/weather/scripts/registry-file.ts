import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { RegistrySchema, type Resort } from "@firstchair/resorts/schema";
import { format, resolveConfig } from "prettier";

import { setResortField } from "../src/registry.ts";

export const REGISTRY_PATH = fileURLToPath(
  import.meta.resolve("@firstchair/resorts/data/resorts.json"),
);

/** US resorts from resorts.json, optionally only `slugs`. */
export async function usResorts(slugs: readonly string[] = []): Promise<Resort[]> {
  const { resorts } = RegistrySchema.parse(JSON.parse(await readFile(REGISTRY_PATH, "utf8")));
  const only = new Set(slugs);
  return resorts.filter((r) => r.country === "US" && (!only.size || only.has(r.slug)));
}

/** Applies `edits` to resorts.json, validates and formats the result, and writes it if it changed. */
export async function writeRegistryFields(
  edits: readonly { slug: string; key: string; value: unknown }[],
): Promise<boolean> {
  const original = await readFile(REGISTRY_PATH, "utf8");
  let text = original;
  for (const edit of edits) text = setResortField(text, edit.slug, edit.key, edit.value);
  RegistrySchema.parse(JSON.parse(text));
  const config = (await resolveConfig(REGISTRY_PATH)) ?? {};
  text = await format(text, { ...config, filepath: REGISTRY_PATH });
  if (text === original) return false;
  await writeFile(REGISTRY_PATH, text);
  return true;
}
