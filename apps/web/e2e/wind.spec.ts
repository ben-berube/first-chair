import { expect, test, type Page } from "@playwright/test";

import {
  blockTiles,
  copperStatus,
  hideDevOverlay,
  mockGeo,
  mockStatus,
  mockWeather,
  NOW,
  syntheticWeather,
} from "./fixtures";

const HOUR_MS = 60 * 60 * 1000;
const isoParam = (hoursFromNow: number) =>
  new Date(NOW.getTime() + hoursFromNow * HOUR_MS).toISOString().replace(":00.000Z", "Z");

const windChip = (page: Page) =>
  page.getByRole("region", { name: "Map layers" }).getByRole("button", { name: /^Wind/ });
const rose = (page: Page) => page.getByRole("region", { name: "Summit wind" });
const liftRow = (page: Page, name: string) =>
  page.getByRole("region", { name: "Lifts" }).getByRole("listitem").filter({ hasText: name });

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: NOW });
  await hideDevOverlay(page);
  await mockGeo(page);
  await blockTiles(page);
  await mockStatus(page, { "copper-mountain": () => copperStatus() });
  await mockWeather(page, { "copper-mountain": () => syntheticWeather("copper-mountain") });
});

// The synthetic storm peaks 95 hours before NOW: gusts 70 km/h at the summit, 53 at mid, 36 at the base.
test("at the storm's peak wind turns on and badges the lifts topping out in the summit band", async ({
  page,
}) => {
  await page.goto(`/r/copper-mountain?t=${isoParam(-95)}`);

  await expect(rose(page)).toContainText("WNW 47");
  await expect(rose(page)).toContainText("Gusts 70");
  await expect(rose(page)).toHaveAttribute("data-gusty", "true");
  await expect(windChip(page)).toHaveAttribute("aria-pressed", "true");
  await expect(windChip(page)).toContainText("auto");

  await expect(liftRow(page, "Super Bee")).toContainText("wind hold risk");
  await expect(liftRow(page, "Storm King")).toContainText("wind hold risk");
  // American Eagle tops out at 3,420 m, in the mid band, under its 55 km/h fixed-grip limit.
  await expect(liftRow(page, "American Eagle")).not.toContainText("wind hold risk");

  await liftRow(page, "Storm King").getByRole("button").click();
  await expect(page.getByRole("region", { name: "Storm King details" })).toContainText(
    "Wind hold risk",
  );
});

test("a calm day leaves wind off until it is switched on, and switching back returns to auto", async ({
  page,
}) => {
  await page.goto("/r/copper-mountain");

  await expect(rose(page)).toContainText("Gusts 32");
  await expect(rose(page)).not.toHaveAttribute("data-gusty", "true");
  await expect(windChip(page)).toHaveAttribute("aria-pressed", "false");

  await windChip(page).click();
  await expect(windChip(page)).toHaveAttribute("aria-pressed", "true");
  expect(new URL(page.url()).searchParams.get("wind")).toBe("on");

  await windChip(page).click();
  await expect(windChip(page)).toHaveAttribute("aria-pressed", "false");
  expect(new URL(page.url()).searchParams.has("wind")).toBe(false);
});

test("?wind=off keeps the layer and its badges off on a windy day", async ({ page }) => {
  await page.goto(`/r/copper-mountain?t=${isoParam(-95)}&wind=off`);

  await expect(rose(page)).toContainText("Gusts 70");
  await expect(windChip(page)).toHaveAttribute("aria-pressed", "false");
  await expect(liftRow(page, "Super Bee")).toBeVisible();
  await expect(liftRow(page, "Super Bee")).not.toContainText("wind hold risk");
});
