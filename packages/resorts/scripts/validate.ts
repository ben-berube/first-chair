// Build step: fail the build when data/resorts.json does not match the schema.
import data from "../data/resorts.json" with { type: "json" };
import { RegistrySchema, TIERS } from "../src/schema.ts";

const result = RegistrySchema.safeParse(data);
if (!result.success) {
  for (const issue of result.error.issues) {
    console.error(`resorts.json ${issue.path.join(".")}: ${issue.message}`);
  }
  process.exit(1);
}

const { resorts } = result.data;
const summary = TIERS.map((tier) => {
  const inTier = resorts.filter((r) => r.tier === tier);
  const destinations = new Set(inTier.map((r) => r.group ?? r.slug)).size;
  return `${tier} ${destinations} destinations (${inTier.length} resorts)`;
});
console.log(`resorts.json valid: ${summary.join(", ")}`);
