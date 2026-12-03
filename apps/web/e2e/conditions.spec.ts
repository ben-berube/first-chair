import { expect, test, type Page } from "@playwright/test";

import type { ActiveAlert, ResortWeatherResponse } from "../src/lib/weather/read";
import {
  blockTiles,
  copperStatus,
  hideDevOverlay,
  mockGeo,
  mockStatus,
  mockWeather,
  NOW,
  syntheticWeather,
  uncoveredStatus,
} from "./fixtures";

const HOUR_MS = 60 * 60 * 1000;
const isoParam = (hoursFromNow: number) =>
  new Date(NOW.getTime() + hoursFromNow * HOUR_MS).toISOString().replace(":00.000Z", "Z");

const panel = (page: Page) => page.getByRole("region", { name: "Conditions" });
const alerts = (page: Page) => page.getByRole("region", { name: "Weather alerts" });

const winterStorm: ActiveAlert = {
  id: "urn:oid:winter-storm",
  event: "Winter Storm Warning",
  headline: "Winter Storm Warning issued December 1 by NWS Boulder CO",
  severity: "Moderate",
  urgency: "Expected",
  certainty: "Likely",
  areaDesc: "Gore and Park Ranges",
  description: null,
  instruction: null,
  url: null,
  senderName: "NWS Boulder CO",
  office: "BOU",
  sentAt: new Date(NOW.getTime() - 2 * HOUR_MS).toISOString(),
  onsetAt: new Date(NOW.getTime() + 20 * HOUR_MS).toISOString(),
  expiresAt: new Date(NOW.getTime() + 50 * HOUR_MS).toISOString(),
  endsAt: new Date(NOW.getTime() + 50 * HOUR_MS).toISOString(),
  source: "nws",
};

/** Synthetic weather with a SNOTEL station at 112 cm yesterday and a Winter Storm Warning over the forecast storm. */
function copperWeather(): ResortWeatherResponse {
  return {
    ...syntheticWeather("copper-mountain"),
    snotel: [
      {
        stationId: "415:CO:SNTL",
        latest: null,
        observations: [
          {
            date: "2026-11-30",
            snowDepthCm: 112,
            sweMm: null,
            precipAccumMm: null,
            tempMinC: null,
            tempMaxC: null,
            tempAvgC: null,
            source: "snotel",
          },
        ],
      },
    ],
    alerts: [winterStorm],
  };
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: NOW });
  await hideDevOverlay(page);
  await mockGeo(page);
  await blockTiles(page);
  await mockWeather(page, { "copper-mountain": copperWeather });
});

test("now shows the resort's report first, the model where it is silent, SNOTEL beside the base, and the alert", async ({
  page,
}) => {
  await mockStatus(page, { "copper-mountain": () => copperStatus() });
  await page.goto("/r/copper-mountain");

  // 15.2 cm and 86 cm in the report; US resorts default to inches.
  await expect(panel(page).getByTestId("new-snow-h24")).toHaveText("6″");
  await expect(panel(page).getByTestId("new-snow-h24")).toHaveAttribute(
    "data-source",
    "resort-report",
  );
  await expect(panel(page).getByTestId("base-depth-report")).toHaveText("34″");
  await expect(panel(page).getByTestId("base-depth-snotel")).toHaveText("44″");
  await expect(panel(page).getByTestId("base-depth-snotel")).toHaveAttribute(
    "data-source",
    "snotel",
  );
  // The feed has no 7-day total, so the model fills it in, marked as such.
  await expect(panel(page).getByTestId("new-snow-d7")).toHaveAttribute("data-source", "open-meteo");
  await expect(panel(page).getByTestId("new-snow-d7-note")).toHaveText("not reported");
  await expect(panel(page).getByTestId("report-status")).toHaveAttribute("data-status", "reported");
  await expect(panel(page).getByTestId("conditions-phase")).toHaveText("Now");

  // The forecast storm 20 hours out clears 5 cm in 12 hours.
  await expect(panel(page).getByTestId("next-storm")).toHaveAttribute("data-kind", "storm");
  await expect(panel(page).getByTestId("next-storm")).toContainText("Wed");
  await expect(panel(page).getByTestId("temp-summit")).toContainText("°F");

  await expect(alerts(page)).toContainText("Winter Storm Warning");
  await expect(alerts(page).getByRole("link", { name: "NWS Boulder CO" })).toHaveAttribute(
    "href",
    "https://www.weather.gov/bou/",
  );
});

test("a resort without a report still gets a full panel from the model, with the report rows marked", async ({
  page,
}) => {
  await mockStatus(page, { "copper-mountain": () => uncoveredStatus("copper-mountain") });
  await page.goto("/r/copper-mountain");

  await expect(panel(page).getByTestId("report-status")).toHaveAttribute(
    "data-status",
    "no-adapter",
  );
  for (const key of ["h24", "h48", "d7"]) {
    await expect(panel(page).getByTestId(`new-snow-${key}`)).toHaveAttribute(
      "data-source",
      "open-meteo",
    );
    await expect(panel(page).getByTestId(`new-snow-${key}-note`)).toHaveText("no resort report");
  }
  await expect(panel(page).getByTestId("base-depth-report")).toHaveText("no resort report");
  await expect(panel(page).getByTestId("season-total")).toHaveText("no resort report");
  await expect(panel(page).getByTestId("base-depth-snotel")).toHaveText("44″");
  await expect(panel(page).getByTestId("freezing-level")).toBeVisible();
});

test("the panel follows ?t= and the timeline, and a snowfall bar moves the timeline", async ({
  page,
}) => {
  await mockStatus(page, { "copper-mountain": () => copperStatus() });
  // 90 hours back: the day after the big storm, when the model has 24 hours of it on the summit.
  await page.goto(`/r/copper-mountain?t=${isoParam(-90)}`);

  await expect(panel(page).getByTestId("conditions-phase")).toHaveText("Past");
  await expect(panel(page).getByTestId("new-snow-h24")).toHaveAttribute(
    "data-source",
    "open-meteo",
  );
  await expect(panel(page).getByTestId("new-snow-h24-note")).toHaveText("report is for now");
  await expect(panel(page).getByTestId("report-status")).toHaveAttribute(
    "data-status",
    "not-at-moment",
  );
  const past = await panel(page).getByTestId("new-snow-h24").textContent();
  expect(Number.parseInt(past ?? "", 10)).toBeGreaterThan(5);

  // The last forecast day's bar ends at the end of the forecast.
  await panel(page)
    .getByRole("button", { name: /^Forecast/ })
    .last()
    .click();
  await expect(panel(page).getByTestId("conditions-phase")).toHaveText("Forecast");
  await expect(page).toHaveURL(/t=2026-12-04T/);
  await expect(panel(page).getByTestId("next-storm")).toHaveText(/No forecast past this moment/);
});

test("past the forecast storm, a dry forecast shorter than three days says where it ends", async ({
  page,
}) => {
  await mockStatus(page, { "copper-mountain": () => copperStatus() });
  await page.goto(`/r/copper-mountain?t=${isoParam(48)}`);
  await expect(panel(page).getByTestId("next-storm")).toHaveAttribute("data-kind", "dry");
  await expect(panel(page).getByTestId("next-storm")).toContainText("the end of the forecast");
});

test("the unit toggle switches the panel and is remembered", async ({ page }) => {
  // Two full page loads.
  test.slow();
  await mockStatus(page, { "copper-mountain": () => copperStatus() });
  await page.goto("/r/copper-mountain");

  await expect(panel(page).getByTestId("new-snow-h24")).toHaveText("6″");
  await panel(page).getByRole("button", { name: "cm · °C" }).click();
  await expect(panel(page).getByTestId("new-snow-h24")).toHaveText("15 cm");
  await expect(panel(page).getByTestId("temp-summit")).toContainText("°C");
  await expect(panel(page).getByTestId("wind-summit")).toBeVisible();
  await expect(panel(page).getByRole("columnheader", { name: "Wind km/h" })).toBeVisible();

  await page.reload();
  await expect(panel(page).getByTestId("new-snow-h24")).toHaveText("15 cm");
  await expect(panel(page).getByRole("button", { name: "cm · °C" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});
