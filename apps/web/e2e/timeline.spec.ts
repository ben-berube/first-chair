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
import { formatTimeParam } from "../src/lib/timeline/url";

const HOUR_MS = 60 * 60 * 1000;
const at = (hoursFromNow: number) => new Date(NOW.getTime() + hoursFromNow * HOUR_MS);
const isoParam = (d: Date) => d.toISOString().replace(":00.000Z", "Z");

const track = (page: Page) => page.getByRole("slider", { name: "Snow timeline" });
const readout = (page: Page) => page.getByRole("region", { name: "Snow as of the timeline" });
const scrubbedTo = async (page: Page) =>
  Date.parse((await track(page).getAttribute("data-t")) ?? "");

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: NOW });
  await hideDevOverlay(page);
  await mockGeo(page);
  await blockTiles(page);
  await mockStatus(page, { "copper-mountain": () => copperStatus() });
  await mockWeather(page, { "copper-mountain": () => syntheticWeather("copper-mountain") });
});

// The synthetic storm runs from 110 to 80 hours before NOW.
test("?t= restores the scrubber and the readout", async ({ page }) => {
  const afterStorm = at(-80);
  await page.goto(`/r/copper-mountain?t=${isoParam(afterStorm)}`);

  await expect(track(page)).toHaveAttribute("data-t", afterStorm.toISOString());
  await expect(page.getByTestId("timeline-moment")).toHaveText("Sat, Nov 28, 2:00 AM MST");
  await expect(page.getByTestId("timeline-phase")).toHaveText("Past");
  await expect(page.getByTestId("timeline-24h")).toHaveText(/^[1-9]\d* cm$/);
  await expect(page.getByTestId("timeline-temp")).toHaveText(/°C$/);
  await expect(page.getByTestId("timeline-sparkline").locator("rect").first()).toBeAttached();
  await expect(page.getByRole("figure", { name: "Snow shading legend" })).toContainText(
    "not measured depth",
  );
  expect(new URL(page.url()).searchParams.get("t")).toBe(isoParam(afterStorm));
});

test("before the storm there is no new snow", async ({ page }) => {
  await page.goto(`/r/copper-mountain?t=${isoParam(at(-120))}`);
  await expect(page.getByTestId("timeline-72h")).toHaveText("0 cm");
  await expect(page.getByTestId("timeline-24h")).toHaveText("0 cm");
});

test("a forecast hour is marked as forecast", async ({ page }) => {
  await page.goto(`/r/copper-mountain?t=${isoParam(at(30))}`);
  await expect(page.getByTestId("timeline-phase")).toHaveText("Forecast");
  await expect(track(page)).toHaveAttribute("aria-valuetext", /, forecast$/);
});

test("arrow keys step an hour, Shift steps six, and the URL follows", async ({ page }) => {
  await page.goto("/r/copper-mountain");
  await expect(page.getByTestId("timeline-phase")).toHaveText("Now");
  expect(Math.abs((await scrubbedTo(page)) - NOW.getTime())).toBeLessThan(60_000);

  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Shift+ArrowLeft");
  await expect(track(page)).toHaveAttribute("data-t", at(-7).toISOString());
  await expect(readout(page).getByRole("button", { name: "Now" })).toBeVisible();

  await page.clock.runFor(500);
  await expect.poll(() => new URL(page.url()).searchParams.get("t")).toBe(isoParam(at(-7)));

  await track(page).focus();
  await page.keyboard.press("End");
  await expect(track(page)).toHaveAttribute("data-t", at(71).toISOString());
  await page.keyboard.press("PageUp");
  await expect(track(page)).toHaveAttribute("data-t", at(71).toISOString());
  await page.keyboard.press("PageDown");
  await expect(track(page)).toHaveAttribute("data-t", at(47).toISOString());

  await readout(page).getByRole("button", { name: "Now" }).click();
  await expect(page.getByTestId("timeline-phase")).toHaveText("Now");
});

test("clicking the track scrubs to that hour", async ({ page }) => {
  await page.goto("/r/copper-mountain");
  const box = (await track(page).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  // 239 hours from 168 back to 71 forward: the middle is about 48 hours ago.
  const t = await scrubbedTo(page);
  expect(Math.abs(t - at(-48.5).getTime())).toBeLessThanOrEqual(HOUR_MS);
  expect(t % HOUR_MS).toBe(0);
});

test("plays at 12x and pauses where it stopped", async ({ page }) => {
  await page.goto(`/r/copper-mountain?t=${isoParam(at(-100))}`);
  await expect(track(page)).toHaveAttribute("data-t", at(-100).toISOString());

  await page
    .getByRole("group", { name: "Playback speed" })
    .getByRole("button", { name: "12×" })
    .click();
  await expect(page.getByRole("button", { name: "12×" })).toHaveAttribute("aria-pressed", "true");

  // Stop the page clock so only runFor moves animation frames: 2 s at 12 hours a second.
  await page.clock.pauseAt(at(0.1));
  await page.getByRole("button", { name: "Play timeline" }).click();
  await page.clock.runFor(2000);
  await page.getByRole("button", { name: "Pause timeline" }).click();

  const stopped = await scrubbedTo(page);
  const played = (stopped - at(-100).getTime()) / HOUR_MS;
  expect(played).toBeGreaterThan(22);
  expect(played).toBeLessThan(26);
  await page.clock.runFor(2000);
  expect(await scrubbedTo(page)).toBe(stopped);
  await expect.poll(() => new URL(page.url()).searchParams.get("t")).toBe(formatTimeParam(stopped));
});

test("plays to the end of the forecast and stops there", async ({ page }) => {
  await page.goto(`/r/copper-mountain?t=${isoParam(at(60))}`);
  await page.getByRole("button", { name: "12×" }).click();
  await page.getByRole("button", { name: "Play timeline" }).click();
  await page.clock.runFor(3000);
  await expect(track(page)).toHaveAttribute("data-t", at(71).toISOString());
  await expect(page.getByRole("button", { name: "Play timeline" })).toBeVisible();
});
