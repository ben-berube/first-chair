// Compares the registry with Ikon's published access list. Network access required; not run in CI.
// Usage: pnpm --filter @firstchair/resorts verify:ikon [productCode]
import data from "../data/resorts.json" with { type: "json" };
import { RegistrySchema, type Tier } from "../src/schema.ts";

const product = process.argv[2] ?? "ikonpass2627";
// The JSON www.ikonpass.com/en/access-details renders from.
const ACCESS_URL = "https://www.ikonpass.com/static/json/access-details.json";
// Bonus mountains live in Ikon's CMS, not the access list.
const BONUS_QUERY =
  "https://bjsgnxuy.apicdn.sanity.io/v2021-10-21/data/query/ikon-prod?query=" +
  encodeURIComponent('*[_type=="passDetailsPage" && defined(bonusSection)].bonusSection');

type AccessDetails = {
  data: {
    product_code: string;
    access: { access_type: string; resorts: { code: string; name: string }[] }[];
  }[];
};
type BonusSection = { destinations?: { destination?: { en?: string } }[] };

const { groups, resorts } = RegistrySchema.parse(data);

function registryCodes(tier: Tier): Set<string> {
  const codes = new Set<string>();
  for (const r of resorts.filter((x) => x.tier === tier)) {
    const code = r.group ? groups[r.group]?.ikonCode : r.ikonCode;
    if (code) codes.add(code);
  }
  return codes;
}

const words = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[’']/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !["ski", "area", "resort", "mountain", "recreation"].includes(w));
const sameName = (a: string, b: string) => {
  const [x, y] = [words(a), words(b)].sort((p, q) => p.length - q.length);
  return x!.length > 0 && x!.every((w) => y!.includes(w));
};

let failed = false;
const report = (label: string, missing: string[], extra: string[]) => {
  if (missing.length) console.log(`  ${label} on Ikon but not in registry: ${missing.join(", ")}`);
  if (extra.length) console.log(`  ${label} in registry but not on Ikon: ${extra.join(", ")}`);
  failed ||= missing.length > 0 || extra.length > 0;
};

const access = (await (await fetch(ACCESS_URL)).json()) as AccessDetails;
const pass = access.data.find((p) => p.product_code === product);
if (!pass) throw new Error(`product ${product} not found in ${ACCESS_URL}`);

const ikonTiers: Record<Exclude<Tier, "bonus">, Map<string, string>> = {
  unlimited: new Map(),
  "seven-day": new Map(),
};
for (const a of pass.access) {
  const tier = a.access_type === "Unlimited" ? "unlimited" : "seven-day";
  for (const r of a.resorts) ikonTiers[tier].set(r.code, r.name);
}

for (const tier of ["unlimited", "seven-day"] as const) {
  const ikon = ikonTiers[tier];
  const ours = registryCodes(tier);
  console.log(`${tier}: Ikon ${ikon.size}, registry ${ours.size}`);
  report(
    tier,
    [...ikon].filter(([code]) => !ours.has(code)).map(([code, name]) => `${name} (${code})`),
    [...ours].filter((code) => !ikon.has(code)),
  );
}

const sections = (await (await fetch(BONUS_QUERY)).json()) as { result: BonusSection[] };
const bonus = sections.result
  .map((s) => (s.destinations ?? []).map((d) => d.destination?.en).filter((n): n is string => !!n))
  .sort((a, b) => b.length - a.length)[0]
  ?.map((n) => n.split(",")[0]!.trim());
if (!bonus?.length) throw new Error("no bonus mountains found in Ikon CMS");
const ourBonus = resorts.filter((r) => r.tier === "bonus").map((r) => r.name);
console.log(`bonus: Ikon ${bonus.length}, registry ${ourBonus.length}`);
report(
  "bonus",
  bonus.filter((n) => !ourBonus.some((o) => sameName(n, o))),
  ourBonus.filter((o) => !bonus.some((n) => sameName(n, o))),
);

console.log(failed ? "Registry differs from Ikon." : "Registry matches Ikon.");
process.exit(failed ? 1 : 0);
