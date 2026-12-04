import { expect, test, type Page } from "@playwright/test";

import { asset } from "./camera-fixtures";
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

const SUMMIT = "copper-mountain-union-peak";
const FRAME_ROUTE = /\/api\/resorts\/copper-mountain\/cameras\/([^/]+)\/frame/;
const REFRESH_MS = 300_000;

const billboards = (page: Page) => page.getByTestId("camera-billboard");
const billboard = (page: Page, id: string) =>
  page.locator(`[data-testid=camera-billboard][data-camera-id="${id}"]`);
const viewer = (page: Page) => page.getByRole("dialog", { name: "Union Peak camera" });
const heading = (page: Page) => page.getByTestId("map-heading");

/** Serves every billboard frame through the proxy route, each stamped `minutes` after the previous one. */
async function serveFrames(page: Page) {
  const requests: string[] = [];
  await page.route(FRAME_ROUTE, (route) => {
    const id = FRAME_ROUTE.exec(route.request().url())![1]!;
    const n = requests.filter((r) => r === id).length;
    requests.push(id);
    return route.fulfill({
      contentType: "image/jpeg",
      headers: { "x-frame-time": new Date(NOW.getTime() - 120_000 + n * REFRESH_MS).toISOString() },
      body: asset("frame.jpg"),
    });
  });
  return requests;
}

async function setUp(page: Page) {
  await page.clock.install({ time: NOW });
  await hideDevOverlay(page);
  await mockGeo(page);
  await blockTiles(page);
  await mockStatus(page, { "copper-mountain": () => copperStatus() });
  await mockWeather(page, { "copper-mountain": () => syntheticWeather("copper-mountain") });
  await page.route(/^https:\/\/(watch\.hdrelay\.io|img\.hdrelay\.com)\//, (route) =>
    route.fulfill({ contentType: "image/jpeg", body: asset("frame.jpg") }),
  );
}

async function centerOf(page: Page, id: string) {
  const box = (await billboard(page, id).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test.beforeEach(async ({ page }) => {
  await setUp(page);
});

test("puts Copper's cameras on the mountain, hovers, opens, looks through the summit cam, and Escape restores the view", async ({
  page,
}) => {
  await serveFrames(page);
  await page.goto("/r/copper-mountain");

  await expect(billboard(page, SUMMIT)).toHaveAttribute("data-frame-at", /\d+/);
  expect(await billboards(page).count()).toBeGreaterThanOrEqual(4);
  await expect(page.getByRole("button", { name: /Excelerator and 1 more camera/ })).toBeVisible();
  const start = await heading(page).textContent();

  const summit = await centerOf(page, SUMMIT);
  await page.mouse.move(summit.x, summit.y);
  const tooltip = page.getByTestId("camera-tooltip");
  await expect(tooltip).toContainText("Union Peak");
  await expect(tooltip).toContainText("Last frame 9:58 AM");

  // deck.gl drops a tap whose press outlasts 250 ms, which a software-rendered frame under parallel workers can cause.
  await expect(async () => {
    if (!(await viewer(page).isVisible())) await page.mouse.click(summit.x, summit.y);
    await expect(viewer(page)).toBeVisible({ timeout: 3000 });
  }).toPass();
  await expect(viewer(page)).toHaveAttribute("data-placement", "anchored");
  const panel = (await viewer(page).boundingBox())!;
  const near = Math.min(
    Math.abs(panel.x - summit.x),
    Math.abs(panel.x + panel.width - summit.x),
    Math.abs(panel.y - summit.y),
    Math.abs(panel.y + panel.height - summit.y),
  );
  expect(near).toBeLessThan(120);

  await viewer(page).getByRole("button", { name: "Look through this cam" }).click();
  await expect(viewer(page)).toHaveAttribute("data-placement", "overlay");
  await expect(viewer(page)).toContainText("Looking through", { timeout: 15_000 });
  await expect(heading(page)).toHaveText("NE 025°");
  await expect
    .poll(() =>
      viewer(page)
        .getByTestId("camera-frame")
        .evaluate((el) => getComputedStyle(el).opacity),
    )
    .toBe("0.5");
  await expect(billboard(page, SUMMIT)).toHaveCount(0);

  await page.keyboard.press("Escape");
  await expect(viewer(page)).toBeHidden();
  await expect(heading(page)).toHaveText(start!);
  await expect(billboard(page, SUMMIT)).toBeVisible();
});

test("keyboard: Tab walks the cameras, Enter opens one, Escape closes it and returns focus", async ({
  page,
}) => {
  await serveFrames(page);
  await page.goto("/r/copper-mountain");
  await expect(billboard(page, SUMMIT)).toBeVisible();
  const ids = await billboards(page).evaluateAll((els) =>
    els.map((el) => (el as HTMLElement).dataset.cameraId!),
  );

  await billboard(page, ids[0]!).focus();
  await expect(page.getByTestId("camera-tooltip")).toBeVisible();
  for (const id of ids.slice(1)) {
    await page.keyboard.press("Tab");
    await expect(billboard(page, id)).toBeFocused();
  }
  await page.keyboard.press("Shift+Tab");
  const target = ids.at(-2)!;
  await expect(billboard(page, target)).toBeFocused();
  await billboard(page, SUMMIT).focus();

  await page.keyboard.press("Enter");
  await expect(viewer(page)).toBeVisible();
  await expect(billboard(page, SUMMIT)).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(viewer(page)).toBeHidden();
  await expect(billboard(page, SUMMIT)).toBeFocused();
});

test("the cams panel flies to a camera's billboard and anchors its viewer there", async ({
  page,
}) => {
  await serveFrames(page);
  await page.goto("/r/copper-mountain");
  await expect(billboard(page, SUMMIT)).toBeVisible();

  await page
    .getByRole("region", { name: "Cameras" })
    .getByRole("button", { name: /Union Peak/ })
    .click();
  await expect(viewer(page)).toHaveAttribute("data-placement", "anchored", { timeout: 10_000 });
  await expect(heading(page)).toHaveText("NE 025°");
  await expect(billboard(page, SUMMIT)).toBeInViewport();
});

test("the Cameras layer toggle hides the billboards and stops fetching their frames", async ({
  page,
}) => {
  const requests = await serveFrames(page);
  await page.goto("/r/copper-mountain");
  await expect(billboard(page, SUMMIT)).toHaveAttribute("data-frame-at", /\d+/);

  const toggle = page.getByRole("button", { name: /^Cameras/ });
  await toggle.click();
  await expect(billboards(page)).toHaveCount(0);
  const before = requests.length;
  await page.clock.fastForward(REFRESH_MS * 3);
  await page.waitForTimeout(500);
  expect(requests.length).toBe(before);

  await toggle.click();
  await expect(billboard(page, SUMMIT)).toBeVisible();
});

test("thumbnails keep refreshing for half an hour without dropping a frame or growing the heap", async ({
  page,
}) => {
  const requests = await serveFrames(page);
  await page.goto("/r/copper-mountain");
  await expect(billboard(page, SUMMIT)).toHaveAttribute("data-frame-at", /\d+/);

  const cdp = await page.context().newCDPSession(page);
  const heap = async () => {
    await cdp.send("HeapProfiler.collectGarbage");
    return (await cdp.send("Runtime.getHeapUsage")).usedSize;
  };
  const summitFrames = () => requests.filter((id) => id === SUMMIT).length;
  const startHeap = await heap();
  const firstAt = Number(await billboard(page, SUMMIT).getAttribute("data-frame-at"));

  for (let cycle = 1; cycle <= 6; cycle++) {
    await page.clock.fastForward(REFRESH_MS);
    await expect.poll(summitFrames).toBe(cycle + 1);
    await expect(billboard(page, SUMMIT)).toHaveAttribute(
      "data-frame-at",
      String(firstAt + cycle * REFRESH_MS),
    );
    await expect(billboard(page, SUMMIT)).toHaveAttribute("data-frame-failed", "false");
  }

  const ids = new Set(requests);
  for (const id of ids) {
    expect(requests.filter((r) => r === id).length, id).toBeLessThanOrEqual(7);
  }
  expect(await heap()).toBeLessThan(startHeap + 8 * 1024 * 1024);
});
