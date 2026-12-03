import { describe, expect, it } from "vitest";

import {
  nwsAlertsUrl,
  nwsHourlyUrl,
  nwsPointUrl,
  officeFromAwipsId,
  parseNwsAlerts,
  parseNwsHourly,
  parseNwsPoint,
  parseWindSpeedKmh,
} from "./nws.ts";

describe("NWS", () => {
  it("resolves a point to its grid and the ids of its forecast zone and county", () => {
    expect(nwsPointUrl(39.471773, -106.156934)).toBe(
      "https://api.weather.gov/points/39.4718,-106.1569",
    );
    const grid = parseNwsPoint({
      properties: {
        gridId: "BOU",
        gridX: 21,
        gridY: 33,
        forecast: "https://api.weather.gov/gridpoints/BOU/21,33/forecast",
        forecastHourly: "https://api.weather.gov/gridpoints/BOU/21,33/forecast/hourly",
        forecastZone: "https://api.weather.gov/zones/forecast/COZ034",
        county: "https://api.weather.gov/zones/county/COC117",
        timeZone: "America/Denver",
      },
    });
    expect(grid).toEqual({
      gridId: "BOU",
      gridX: 21,
      gridY: 33,
      forecastZone: "COZ034",
      county: "COC117",
    });
    expect(nwsHourlyUrl(grid)).toBe(
      "https://api.weather.gov/gridpoints/BOU/21,33/forecast/hourly?units=si",
    );
    expect(nwsAlertsUrl(grid)).toBe("https://api.weather.gov/alerts/active?zone=COZ034,COC117");
  });

  it("converts wind speeds and ranges to km/h", () => {
    expect(parseWindSpeedKmh("10 mph")).toBe(16.1);
    expect(parseWindSpeedKmh("5 to 15 mph")).toBe(24.1);
    expect(parseWindSpeedKmh("16 km/h")).toBe(16);
    expect(parseWindSpeedKmh("20 to 30 km/h")).toBe(30);
    expect(parseWindSpeedKmh("20 kt")).toBe(37);
    expect(parseWindSpeedKmh("")).toBeNull();
    expect(parseWindSpeedKmh(null)).toBeNull();
  });

  it("parses hourly periods in °F or °C", () => {
    const hours = parseNwsHourly({
      properties: {
        periods: [
          {
            number: 1,
            startTime: "2026-12-02T15:00:00-07:00",
            isDaytime: true,
            temperature: 23,
            temperatureUnit: "F",
            windSpeed: "10 to 20 mph",
            windDirection: "NW",
            shortForecast: "Snow Showers Likely",
            probabilityOfPrecipitation: { unitCode: "wmoUnit:percent", value: 60 },
            relativeHumidity: { unitCode: "wmoUnit:percent", value: 82 },
          },
          {
            number: 2,
            startTime: "2026-12-02T16:00:00-07:00",
            isDaytime: false,
            temperature: -6,
            temperatureUnit: "C",
            windSpeed: "24 km/h",
            windDirection: "",
            shortForecast: "Cloudy",
            probabilityOfPrecipitation: { unitCode: "wmoUnit:percent", value: null },
          },
        ],
      },
    });
    expect(hours).toEqual([
      {
        ts: new Date("2026-12-02T22:00:00Z"),
        temperatureC: -5,
        windSpeedKmh: 32.2,
        windDirection: "NW",
        precipProbabilityPct: 60,
        relativeHumidityPct: 82,
        shortForecast: "Snow Showers Likely",
        isDaytime: true,
      },
      {
        ts: new Date("2026-12-02T23:00:00Z"),
        temperatureC: -6,
        windSpeedKmh: 24,
        windDirection: null,
        precipProbabilityPct: null,
        relativeHumidityPct: null,
        shortForecast: "Cloudy",
        isDaytime: false,
      },
    ]);
  });

  it("keeps actual alerts and drops tests and cancellations", () => {
    const feature = (id: string, properties: Record<string, unknown>) => ({
      id: `https://api.weather.gov/alerts/${id}`,
      type: "Feature",
      properties: {
        id,
        event: "Winter Storm Warning",
        status: "Actual",
        messageType: "Alert",
        sent: "2026-12-02T03:12:00-07:00",
        onset: "2026-12-02T17:00:00-07:00",
        expires: "2026-12-03T05:00:00-07:00",
        ends: null,
        severity: "Moderate",
        certainty: "Likely",
        urgency: "Expected",
        areaDesc: "Gore and Park Ranges; Summit County",
        headline: "Winter Storm Warning issued December 2 at 3:12AM MST by NWS Boulder CO",
        description: "Heavy snow expected.",
        instruction: null,
        senderName: "NWS Boulder CO",
        parameters: { AWIPSidentifier: ["WSWBOU"], NWSheadline: ["HEAVY SNOW"] },
        ...properties,
      },
    });
    const alerts = parseNwsAlerts({
      type: "FeatureCollection",
      features: [
        feature("urn:oid:1", {}),
        feature("urn:oid:2", { status: "Test" }),
        feature("urn:oid:3", { messageType: "Cancel" }),
        feature("urn:oid:4", {
          event: "Avalanche Warning",
          messageType: "Update",
          senderName: undefined,
          parameters: {},
        }),
      ],
    });
    expect(alerts.map((a) => [a.id, a.event])).toEqual([
      ["urn:oid:1", "Winter Storm Warning"],
      ["urn:oid:4", "Avalanche Warning"],
    ]);
    expect(alerts[0]).toMatchObject({
      url: "https://api.weather.gov/alerts/urn:oid:1",
      areaDesc: "Gore and Park Ranges; Summit County",
      sentAt: new Date("2026-12-02T10:12:00Z"),
      expiresAt: new Date("2026-12-03T12:00:00Z"),
      endsAt: null,
      instruction: null,
      senderName: "NWS Boulder CO",
      office: "BOU",
    });
    expect(alerts[1]).toMatchObject({ senderName: null, office: null });
  });

  it("reads the issuing office from an AWIPS product id", () => {
    expect(officeFromAwipsId("WSWBOU")).toBe("BOU");
    expect(officeFromAwipsId("NPWSLC")).toBe("SLC");
    expect(officeFromAwipsId(" AVWMSO ")).toBe("MSO");
    expect(officeFromAwipsId("WSW")).toBeNull();
    expect(officeFromAwipsId(null)).toBeNull();
  });
});
