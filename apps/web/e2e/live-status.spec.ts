import { expect, test, type Page } from "@playwright/test";

import {
  blockTiles,
  copperStatus,
  minutesAgo,
  mockGeo,
  mockStatus,
  NOW,
  uncoveredStatus,
  winterParkStatus,
} from "./fixtures";

const hud = (page: Page) => page.getByRole("region", { name: "Live status" });
const pill = (page: Page) => page.getByTestId("freshness-pill");
const liftsPanel = (page: Page) => page.getByRole("region", { name: "Lifts", exact: true });
const group = (page: Page, status: string) => liftsPanel(page).locator(`[data-status="${status}"]`);

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: NOW });
  await mockGeo(page);
  await blockTiles(page);
});

test("shows open terrain, freshness, and every lift grouped by status", async ({ page }) => {
  await mockStatus(page, { "copper-mountain": () => copperStatus() });
  await page.goto("/r/copper-mountain");

  await expect(hud(page)).toHaveAttribute("data-coverage", "live");
  await expect(hud(page)).toContainText("Lifts2/4");
  await expect(hud(page)).toContainText("Trails1/2");
  await expect(hud(page)).toContainText("Acres1,210");
  await expect(hud(page)).toContainText("24h15 cm");
  await expect(hud(page)).toContainText("Base86 cm");
  await expect(pill(page)).toHaveText("updated 4 min ago");
  await expect(pill(page)).toHaveAttribute("data-tone", "fresh");

  await expect(group(page, "open")).toContainText("American Eagle");
  await expect(group(page, "hold")).toContainText("Super Bee");
  await expect(group(page, "hold")).toContainText("Wind Hold");
  await expect(group(page, "closed")).toContainText("Storm King");

  const unmatched = group(page, "open").getByText("Rugrat Carpet").locator("..");
  await expect(unmatched).toContainText("not on map");
  await expect(group(page, "open").getByRole("button", { name: /Rugrat Carpet/ })).toHaveCount(0);

  await group(page, "hold")
    .getByRole("button", { name: /Super Bee/ })
    .click();
  const card = page.getByRole("region", { name: "Super Bee details" });
  await expect(card).toContainText("On hold");
});

test("a lift put on hold upstream turns amber by the next poll, and old data turns stale", async ({
  page,
}) => {
  let status = copperStatus();
  await mockStatus(page, { "copper-mountain": () => status });
  await page.goto("/r/copper-mountain");
  await group(page, "open")
    .getByRole("button", { name: /American Eagle/ })
    .click();
  const card = page.getByRole("region", { name: "American Eagle details" });
  await expect(card).toContainText("Open");

  status = {
    ...status,
    lifts: status.lifts.map((l) => (l.name === "American Eagle" ? { ...l, status: "hold" } : l)),
  };
  await page.clock.runFor(60_000);
  await expect(group(page, "hold")).toContainText("American Eagle");
  await expect(card).toContainText("On hold");
  await expect(hud(page)).toContainText("Lifts1/4");

  status = { ...copperStatus(), observedAt: minutesAgo(31) };
  await page.clock.runFor(60_000);
  await expect(pill(page)).toHaveText("stale");
  await expect(pill(page)).toHaveAttribute("data-tone", "stale");
});

test("switching between Copper and Winter Park carries nothing over", async ({ page }) => {
  await mockStatus(page, {
    "copper-mountain": () => copperStatus(),
    "winter-park": () => winterParkStatus(),
  });
  await page.goto("/r/copper-mountain");
  await expect(hud(page)).toContainText("Lifts2/4");

  const goTo = async (name: string) => {
    await page.keyboard.press("ControlOrMeta+k");
    await page.getByRole("combobox", { name: "Search resorts" }).fill(name);
    await page.keyboard.press("Enter");
  };

  await goTo("Winter Park");
  await expect(page).toHaveURL(/\/r\/winter-park/);
  await expect(hud(page)).toContainText("Lifts1/2");
  await expect(pill(page)).toHaveText("updated 10 min ago");
  await expect(liftsPanel(page)).toContainText("Panoramic Express");
  await expect(liftsPanel(page)).not.toContainText("American Eagle");
  await expect(liftsPanel(page)).not.toContainText("Super Bee");

  await goTo("Copper Mountain");
  await expect(page).toHaveURL(/\/r\/copper-mountain/);
  await expect(hud(page)).toContainText("Lifts2/4");
  await expect(liftsPanel(page)).not.toContainText("Panoramic Express");
});

test("a resort with no adapter shows a grey HUD and never a status", async ({ page }) => {
  await mockStatus(page, { stratton: () => uncoveredStatus("stratton") });
  await page.goto("/r/stratton");

  await expect(hud(page)).toHaveAttribute("data-coverage", "none");
  await expect(pill(page)).toHaveText("no live feed yet");
  await expect(pill(page)).toHaveAttribute("data-tone", "grey");
  await expect(hud(page)).toContainText("isn't wired up for Stratton yet");
  await expect(hud(page)).not.toContainText("Lifts");
  await expect(liftsPanel(page)).toContainText("No live lift feed for this resort yet.");
});
