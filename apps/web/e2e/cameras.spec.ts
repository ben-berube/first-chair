import { expect, test, type Page } from "@playwright/test";

import type { ResortCamerasResponse } from "../src/lib/cameras/read";
import {
  asset,
  CAM_ORIGIN,
  camera,
  COPPER_WEBCAMS,
  mockCameras,
  serveCameras,
  stubYouTube,
} from "./camera-fixtures";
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

const COLORADO_FIVE = ["copper-mountain", "winter-park", "steamboat", "arapahoe-basin", "eldora"];
/** Mirrors CAMERA_LOAD_TIMEOUT_MS in camera-viewer.tsx. */
const LOAD_TIMEOUT_MS = 15_000;

const panel = (page: Page) => page.getByRole("region", { name: "Cameras" });
const viewer = (page: Page, name: string) => page.getByRole("dialog", { name: `${name} camera` });
const stage = (page: Page) => page.getByTestId("camera-stage");

async function setUp(page: Page) {
  await page.clock.install({ time: NOW });
  await hideDevOverlay(page);
  await mockGeo(page);
  await blockTiles(page);
  await mockStatus(
    page,
    Object.fromEntries(
      COLORADO_FIVE.map((slug) => [
        slug,
        slug === "copper-mountain" ? () => copperStatus() : () => uncoveredStatus(slug),
      ]),
    ),
  );
  await mockWeather(page, { "copper-mountain": () => syntheticWeather("copper-mountain") });
  await stubYouTube(page);
}

async function openCamera(page: Page, name: string) {
  await panel(page).getByRole("button", { name }).click();
  await expect(viewer(page, name)).toBeVisible();
}

const isDecoded = (img: HTMLImageElement) => img.complete && img.naturalWidth > 0;

test.beforeEach(async ({ page }) => {
  await setUp(page);
});

test("lists Copper's cameras with thumbnails and kind badges, and opens a still with its last frame time", async ({
  page,
}) => {
  await page.route(/^https:\/\/(watch\.hdrelay\.io|img\.hdrelay\.com)\//, (route) =>
    route.fulfill({ contentType: "image/jpeg", body: asset("frame.jpg") }),
  );
  await page.goto("/r/copper-mountain");

  const list = panel(page).getByRole("listitem");
  await expect(panel(page).getByRole("heading")).toHaveText(/Cameras \d+/);
  expect(await list.count()).toBeGreaterThanOrEqual(4);
  await expect(list.first()).toContainText("Union Peak");
  await expect(list.first()).toContainText("12,300 ft");
  await expect(list.first().getByTestId("kind-badge")).toHaveText("JPEG");
  await expect
    .poll(() => list.first().getByTestId("camera-thumbnail").evaluate(isDecoded))
    .toBe(true);

  await openCamera(page, "Union Peak");
  const dialog = viewer(page, "Union Peak");
  await expect(stage(page)).toHaveAttribute("data-state", "ready");
  await expect(dialog.getByRole("img", { name: "Union Peak, latest frame" })).toBeVisible();
  await expect(dialog.getByTestId("last-frame")).toHaveText("Last frame 10:00 AM");
  await expect(dialog.locator("footer")).toContainText("12,300 ft · facing NE");
  await expect(dialog.getByRole("link", { name: "© Copper Mountain Resort" })).toHaveAttribute(
    "href",
    COPPER_WEBCAMS,
  );
  await expect(panel(page).getByRole("button", { name: /Union Peak/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );

  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("plays each kind: still, MJPEG, HLS, YouTube, and a vendor's player", async ({ page }) => {
  await serveCameras(page);
  await mockCameras(page, [
    camera("Still", "jpeg", `${CAM_ORIGIN}/still`),
    camera("Motion", "mjpeg", `${CAM_ORIGIN}/live.mjpg`),
    camera("Stream", "hls", `${CAM_ORIGIN}/hls/stream.m3u8`),
    camera("Tube", "youtube", "https://www.youtube.com/embed/vyWAzJAWv4w"),
    camera("Framed", "iframe", `${CAM_ORIGIN}/player.html`),
  ]);
  await page.goto("/r/copper-mountain");
  await expect(panel(page).getByRole("listitem")).toHaveCount(5);
  await expect(panel(page).getByTestId("kind-badge")).toHaveText([
    "JPEG",
    "MJPEG",
    "HLS",
    "YouTube",
    "iframe",
  ]);

  await openCamera(page, "Still");
  await expect(stage(page)).toHaveAttribute("data-state", "ready");
  await expect.poll(() => stage(page).getByRole("img").evaluate(isDecoded)).toBe(true);

  await openCamera(page, "Motion");
  await expect(stage(page)).toHaveAttribute("data-state", "ready");
  await expect.poll(() => stage(page).getByRole("img").evaluate(isDecoded)).toBe(true);

  await openCamera(page, "Stream");
  await expect(stage(page)).toHaveAttribute("data-state", "ready");
  await expect
    .poll(() => page.getByTestId("camera-video").evaluate((v: HTMLVideoElement) => v.readyState))
    .toBeGreaterThanOrEqual(2);

  await openCamera(page, "Tube");
  await expect(stage(page)).toHaveAttribute("data-state", "ready");
  await expect(stage(page).locator("iframe[data-video-id=vyWAzJAWv4w]")).toBeVisible();

  await openCamera(page, "Framed");
  await expect(stage(page)).toHaveAttribute("data-state", "ready");
  await expect(stage(page).frameLocator("iframe").getByText("Vendor player")).toBeVisible();
});

test("a camera that fails or never answers links to the resort instead of showing a blank box", async ({
  page,
}) => {
  await serveCameras(page);
  await page.route("https://down.firstchair.test/**", (route) => route.abort("connectionrefused"));
  await mockCameras(page, [
    camera("Gone", "jpeg", `${CAM_ORIGIN}/gone.jpg`),
    camera("Dead stream", "hls", `${CAM_ORIGIN}/hls/missing.m3u8`),
    camera("Not embeddable", "youtube", "https://www.youtube.com/embed/unavailable"),
    camera("Offline player", "iframe", "https://down.firstchair.test/player.html"),
    camera("Slow", "jpeg", `${CAM_ORIGIN}/slow`),
  ]);
  await page.goto("/r/copper-mountain");

  for (const [name, reason] of [
    ["Gone", "error"],
    ["Dead stream", "error"],
    ["Not embeddable", "error"],
    ["Offline player", "unreachable"],
  ] as const) {
    await openCamera(page, name);
    const fallback = viewer(page, name).getByTestId("camera-fallback");
    await expect(fallback).toHaveAttribute("data-reason", reason);
    await expect(fallback.getByRole("link", { name: "Open on resort site" })).toHaveAttribute(
      "href",
      COPPER_WEBCAMS,
    );
  }

  await openCamera(page, "Slow");
  await expect(stage(page)).toHaveAttribute("data-state", "loading");
  await expect(stage(page)).toContainText("Connecting to the camera…");
  await page.clock.fastForward(LOAD_TIMEOUT_MS + 1_000);
  await expect(viewer(page, "Slow").getByTestId("camera-fallback")).toHaveAttribute(
    "data-reason",
    "timeout",
  );
});

test("every catalogued camera in the Colorado five plays or links out when its host is unreachable", async ({
  page,
}) => {
  test.setTimeout(180_000);
  for (const slug of COLORADO_FIVE) {
    const res = await page.request.get(`/api/resorts/${slug}/cameras`);
    const { cameras } = (await res.json()) as ResortCamerasResponse;
    expect(cameras.length, slug).toBeGreaterThan(0);
    const hosts = new Set(
      cameras.filter((c) => c.kind !== "youtube").map((c) => new URL(c.url).hostname),
    );
    for (const host of hosts) {
      await page.route(`https://${host}/**`, (route) => route.abort("connectionrefused"));
    }

    // With the billboards hidden the panel opens each viewer in place instead of flying the map to all 26.
    await page.goto(`/r/${slug}?hide=cameras`);
    await expect(panel(page).getByRole("listitem")).toHaveCount(cameras.length);
    for (const cam of cameras) {
      await openCamera(page, cam.name);
      await expect(stage(page), cam.id).not.toHaveAttribute("data-state", "loading");
      if (cam.kind === "youtube") {
        await expect(stage(page), cam.id).toHaveAttribute("data-state", "ready");
      } else {
        await expect(
          viewer(page, cam.name).getByRole("link", { name: "Open on resort site" }),
          cam.id,
        ).toHaveAttribute("href", cam.attributionUrl);
      }
      await page.keyboard.press("Escape");
    }
  }
});
