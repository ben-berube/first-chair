import { describe, expect, it } from "vitest";
import raw from "../data/resorts.json";
import {
  RESORTS,
  RESORT_GROUPS,
  RegistrySchema,
  TIERS,
  destinationId,
  getResort,
  listResorts,
  searchResorts,
} from "./index";

// www.ikonpass.com/en/access-details for the 26/27 Ikon Pass, checked 2026-11-30.
// Seven-day includes Alta and Snowbird, which share 7 days between them.
const IKON_DESTINATIONS = { unlimited: 18, "seven-day": 60, bonus: 14 } as const;

const COLORADO_FIVE = ["copper-mountain", "winter-park", "steamboat", "arapahoe-basin", "eldora"];

function km([lng1, lat1]: readonly number[], [lng2, lat2]: readonly number[]): number {
  const rad = Math.PI / 180;
  const dLat = (lat2! - lat1!) * rad;
  const dLng = (lng2! - lng1!) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1! * rad) * Math.cos(lat2! * rad) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(a));
}

function issuesFor(mutate: (data: typeof raw) => void): string[] {
  const data = structuredClone(raw);
  mutate(data);
  const result = RegistrySchema.safeParse(data);
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
}

describe("registry data", () => {
  it("matches the Ikon destination count for each tier", () => {
    for (const tier of TIERS) {
      const destinations = new Set(listResorts({ tier }).map(destinationId));
      expect(destinations.size, tier).toBe(IKON_DESTINATIONS[tier]);
    }
  });

  it("gives every record a center, timezone, website, and default camera pose", () => {
    for (const r of RESORTS) {
      expect(r.center, r.slug).toHaveLength(2);
      expect(r.timezone, r.slug).toMatch(/\//);
      expect(r.website, r.slug).toMatch(/^https:\/\//);
      expect(r.camera.center, r.slug).toHaveLength(2);
      expect(r.camera.zoom, r.slug).toBeGreaterThan(0);
    }
  });

  it("fills status, snow report, and webcam URLs for the Colorado five", () => {
    for (const slug of COLORADO_FIVE) {
      const r = getResort(slug);
      expect(r, slug).toBeDefined();
      expect(r!.statusUrl, slug).toBeDefined();
      expect(r!.snowReportUrl, slug).toBeDefined();
      expect(r!.webcamsUrl, slug).toBeDefined();
    }
  });

  it("keeps camera and weather points near the resort center", () => {
    for (const r of RESORTS) {
      for (const p of [r.camera.center, r.weatherPoints.base, r.weatherPoints.summit]) {
        expect(km(r.center, p), r.slug).toBeLessThan(30);
      }
      expect(r.weatherPoints.base[2], r.slug).toBeLessThan(r.weatherPoints.summit[2]);
    }
  });

  it("maps SNOTEL stations for the Colorado five, Copper Mountain SNOTEL first for Copper", () => {
    for (const slug of COLORADO_FIVE) {
      const ids = getResort(slug)!.snotelStationIds ?? [];
      expect(ids.length, slug).toBeGreaterThanOrEqual(1);
      expect(
        ids.every((id) => id.endsWith(":CO:SNTL")),
        slug,
      ).toBe(true);
    }
    expect(getResort("copper-mountain")!.snotelStationIds?.[0]).toBe("415:CO:SNTL");
  });

  it("has a display name for every group in use", () => {
    for (const r of RESORTS) {
      if (r.group) expect(RESORT_GROUPS[r.group]?.name, r.slug).toBeTruthy();
    }
  });
});

describe("RegistrySchema", () => {
  it("accepts the checked-in registry", () => {
    expect(issuesFor(() => {})).toEqual([]);
  });

  it("rejects a duplicate slug", () => {
    const issues = issuesFor((d) => d.resorts.push(structuredClone(d.resorts[0]!)));
    expect(issues.join("\n")).toMatch(/duplicate slug "arapahoe-basin"/);
  });

  it("rejects a missing timezone", () => {
    const issues = issuesFor((d) => {
      delete (d.resorts[0] as { timezone?: string }).timezone;
    });
    expect(issues.join("\n")).toMatch(/^resorts\.0\.timezone:/m);
  });

  it("rejects an unknown timezone", () => {
    const issues = issuesFor((d) => {
      d.resorts[0]!.timezone = "America/Copper_Mountain";
    });
    expect(issues.join("\n")).toMatch(/resorts\.0\.timezone: unknown IANA timezone/);
  });

  it("rejects a center outside the stated country's bounding box", () => {
    const issues = issuesFor((d) => {
      const copper = d.resorts.find((r) => r.slug === "copper-mountain")!;
      copper.center = [2.3522, 48.8566];
    });
    expect(issues.join("\n")).toMatch(
      /center: \[2\.3522, 48\.8566\] is outside the US bounding box/,
    );
  });

  it("rejects swapped longitude and latitude", () => {
    const issues = issuesFor((d) => {
      const copper = d.resorts.find((r) => r.slug === "copper-mountain")!;
      copper.center = [39.4775, -106.163];
    });
    expect(issues.length).toBeGreaterThan(0);
  });

  it("rejects misspelled keys and unknown groups", () => {
    const issues = issuesFor((d) => {
      (d.resorts[0] as Record<string, unknown>).websiteUrl = "https://example.com";
      (d.resorts[1] as Record<string, unknown>).group = "big-bear";
    });
    expect(issues.join("\n")).toMatch(/websiteUrl/);
    expect(issues.join("\n")).toMatch(/unknown group "big-bear"/);
  });

  it("checks SNOTEL triplets and NWS grids, and keeps both to US resorts", () => {
    const grid = { gridId: "BOU", gridX: 21, gridY: 33, forecastZone: "COZ034", county: "COC117" };
    expect(
      issuesFor((d) => {
        Object.assign(
          d.resorts.find((r) => r.slug === "copper-mountain")!,
          { nws: grid },
        );
      }),
    ).toEqual([]);
    const issues = issuesFor((d) => {
      Object.assign(
        d.resorts.find((r) => r.slug === "copper-mountain")!,
        {
          snotelStationIds: ["Copper Mountain"],
          nws: { ...grid, forecastZone: "Summit" },
        },
      );
      Object.assign(
        d.resorts.find((r) => r.country !== "US")!,
        {
          snotelStationIds: ["415:CO:SNTL"],
          nws: grid,
        },
      );
    }).join("\n");
    expect(issues).toMatch(/snotelStationIds\.0: must be a SNOTEL station triplet/);
    expect(issues).toMatch(/nws\.forecastZone: must be a forecast zone/);
    expect(issues).toMatch(/nws: NWS covers US resorts only/);
    expect(issues).toMatch(/snotelStationIds: SNOTEL covers US resorts only/);
  });
});

describe("helpers", () => {
  it("getResort looks up by slug", () => {
    expect(getResort("copper-mountain")?.name).toBe("Copper Mountain");
    expect(getResort("nowhere")).toBeUndefined();
  });

  it("listResorts filters by tier and country", () => {
    expect(listResorts()).toHaveLength(RESORTS.length);
    expect(listResorts({ tier: "unlimited" })).toHaveLength(18);
    expect(listResorts({ tier: "unlimited", country: "ca" }).map((r) => r.slug)).toEqual([
      "blue-mountain-ontario",
      "tremblant",
    ]);
    const japan = listResorts({ country: "JP" });
    expect(japan.length).toBeGreaterThan(0);
    expect(japan.every((r) => r.country === "JP")).toBe(true);
  });

  it("searchResorts ranks the obvious match first", () => {
    expect(searchResorts("copper")[0]?.slug).toBe("copper-mountain");
    expect(searchResorts("Winter Park")[0]?.slug).toBe("winter-park");
    expect(searchResorts("mount bachelor")[0]?.slug).toBe("mt-bachelor");
    expect(searchResorts("saint moritz")[0]?.slug).toBe("st-moritz");
  });

  it("searchResorts ignores accents and case", () => {
    expect(searchResorts("KITZBUHEL")[0]?.slug).toBe("kitzbuhel");
    expect(searchResorts("megève")[0]?.slug).toBe("megeve");
  });

  it("searchResorts matches group, region, and Ikon code", () => {
    expect(
      searchResorts("aspen snowmass")
        .map((r) => r.slug)
        .sort(),
    ).toEqual(["aspen-highlands", "aspen-mountain", "buttermilk", "snowmass"]);
    expect(searchResorts("skibig3")).toHaveLength(3);
    expect(searchResorts("colorado").map((r) => r.slug)).toEqual(
      expect.arrayContaining(COLORADO_FIVE),
    );
    expect(searchResorts("COP")[0]?.slug).toBe("copper-mountain");
  });

  it("searchResorts handles empty queries and limits", () => {
    expect(searchResorts("   ")).toEqual([]);
    expect(searchResorts("mountain", { limit: 3 })).toHaveLength(3);
  });
});
