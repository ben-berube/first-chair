import { listResorts, searchResorts, TIERS, type Resort, type Tier } from "@firstchair/resorts";

export function tierLabel(tier: Tier): string {
  switch (tier) {
    case "unlimited":
      return "Unlimited";
    case "seven-day":
      return "7-Day";
    case "bonus":
      return "Bonus";
    default: {
      const unreachable: never = tier;
      return unreachable;
    }
  }
}

const byName = (a: Resort, b: Resort) => a.name.localeCompare(b.name, "en");

/** Every resort sorted by name, or the search results in relevance order. */
export function filterResorts(query: string): Resort[] {
  return query.trim() === "" ? listResorts().sort(byName) : searchResorts(query);
}

export type TierGroup = { tier: Tier; resorts: Resort[] };

/** Groups in tier order (unlimited, seven-day, bonus), keeping input order within each group and dropping empty tiers. */
export function groupByTier(resorts: readonly Resort[]): TierGroup[] {
  return TIERS.map((tier) => ({ tier, resorts: resorts.filter((r) => r.tier === tier) })).filter(
    (g) => g.resorts.length > 0,
  );
}

const countryNames = new Intl.DisplayNames(["en"], { type: "region" });

export function regionLabel(resort: Pick<Resort, "region" | "country">): string {
  const country = countryNames.of(resort.country) ?? resort.country;
  return resort.region === country ? country : `${resort.region}, ${country}`;
}

export function resortHref(slug: string): `/r/${string}` {
  return `/r/${slug}`;
}
