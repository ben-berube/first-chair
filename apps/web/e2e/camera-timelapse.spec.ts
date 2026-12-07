import { expect, test, type Page } from "@playwright/test";

import {
  archivedFrameUrl,
  ARCHIVE_INTERVAL_MINUTES,
  parseFrameKey,
  type CameraFramesResponse,
} from "../src/lib/cameras/archive";
import { isCivilDaylight } from "../src/lib/cameras/daylight";
import { syntheticFrame } from "../src/lib/cameras/synthetic-frame";
import { asset, COPPER_WEBCAMS } from "./camera-fixtures";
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

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const UNION_PEAK = "copper-mountain-union-peak";
const [LNG, LAT] = [-106.17495, 39.46833];
/** Noon yesterday in Denver: NOW is 10:00 MST on Tue Dec 1. */
const YESTERDAY_NOON = new Date("2026-11-30T19:00:00.000Z");
const at = (hoursFromNow: number) => new Date(NOW.getTime() + hoursFromNow * HOUR_MS);
const isoParam = (d: Date) => d.toISOString().replace(":00.000Z", "Z");

/** A synthetic daylight archive: a frame every 10 minutes of civil daylight over the timeline's past week. */
function syntheticArchive(): CameraFramesResponse {
  const step = ARCHIVE_INTERVAL_MINUTES * MINUTE_MS;
  const from = NOW.getTime() - 7 * 24 * HOUR_MS;
  const frames = [];
  for (let t = from; t <= NOW.getTime(); t += step) {
    const when = new Date(t);
    if (!isCivilDaylight(when, LAT, LNG)) continue;
    frames.push({
      at: when.toISOString(),
      url: archivedFrameUrl(UNION_PEAK, when),
      width: 320,
      height: 180,
    });
  }
  return {
    cameraId: UNION_PEAK,
    resortSlug: "copper-mountain",
    archive: true,
    attribution: "© Copper Mountain Resort",
    attributionUrl: COPPER_WEBCAMS,
    from: new Date(from).toISOString(),
    to: NOW.toISOString(),
    retentionDays: 14,
    frames,
  };
}

async function mockArchive(page: Page) {
  const archive = syntheticArchive();
  const listed: string[] = [];
  await page.route(/\/api\/cameras\/[^/]+\/frames\?/, (route) => {
    listed.push(route.request().url());
    const id = new URL(route.request().url()).pathname.split("/")[3];
    return id === UNION_PEAK
      ? route.fulfill({ json: archive })
      : route.fulfill({ json: { ...archive, cameraId: id, archive: false, frames: [] } });
  });
  const drawn = new Map<string, Buffer>();
  await page.route(/\/api\/cameras\/[^/]+\/frames\/\d{8}T\d{6}Z\.jpg$/, (route) => {
    const key = route.request().url().split("/").pop()!.replace(".jpg", "");
    let body = drawn.get(key);
    if (!body) {
      const when = parseFrameKey(key)!;
      body = Buffer.from(
        syntheticFrame({
          at: when,
          lat: LAT,
          lng: LNG,
          timeZone: "America/Denver",
          width: 320,
          height: 180,
        }),
      );
      drawn.set(key, body);
    }
    return route.fulfill({ contentType: "image/jpeg", body });
  });
  return { archive, listed };
}

const track = (page: Page) => page.getByRole("slider", { name: "Snow timeline" });
const viewer = (page: Page) => page.getByRole("dialog", { name: "Union Peak camera" });
const frame = (page: Page) => viewer(page).getByTestId("camera-frame");
const archived = (page: Page) => viewer(page).getByTestId("camera-archive");
const shownAt = async (page: Page) =>
  Date.parse((await archived(page).getAttribute("data-at")) || "NaN");
const timelineAt = async (page: Page) =>
  Date.parse((await track(page).getAttribute("data-t")) ?? "");

async function openUnionPeak(page: Page) {
  await page
    .getByRole("region", { name: "Cameras" })
    .getByRole("button", { name: "Union Peak" })
    .click();
  await expect(viewer(page)).toBeVisible();
  await expect(viewer(page).getByTestId("camera-stage")).toHaveAttribute("data-state", "ready");
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: NOW });
  await hideDevOverlay(page);
  await mockGeo(page);
  await blockTiles(page);
  await mockStatus(page, { "copper-mountain": () => copperStatus() });
  await mockWeather(page, { "copper-mountain": () => syntheticWeather("copper-mountain") });
  await page.route(/^https:\/\/(watch\.hdrelay\.io|img\.hdrelay\.com)\//, (route) =>
    route.fulfill({ contentType: "image/jpeg", body: asset("frame.jpg") }),
  );
});

test("scrubbing the timeline to yesterday noon shows yesterday noon's frame in the open viewer", async ({
  page,
}) => {
  await mockArchive(page);
  await page.goto("/r/copper-mountain");
  await openUnionPeak(page);
  await expect(frame(page)).toHaveAttribute("data-view", "live");
  await expect(viewer(page).getByTestId("day-scrub-label")).toHaveText("Live");

  // 22 hours back: three six-hour steps and four one-hour steps.
  await track(page).focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+ArrowLeft");
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowLeft");
  await expect(track(page)).toHaveAttribute("data-t", YESTERDAY_NOON.toISOString());

  await expect(frame(page)).toHaveAttribute("data-view", "frame");
  await expect(archived(page)).toHaveAttribute("data-at", YESTERDAY_NOON.toISOString());
  const image = archived(page).getByRole("img", {
    name: "Union Peak, archived frame from Mon 12:00 PM",
  });
  await expect(image).toHaveAttribute(
    "src",
    "/api/cameras/copper-mountain-union-peak/frames/20261130T190000Z.jpg",
  );
  await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(320);
  await expect(archived(page).getByTestId("archive-time")).toHaveText("Archived · Mon 12:00 PM");
  await expect(
    archived(page).getByRole("link", { name: "© Copper Mountain Resort" }),
  ).toHaveAttribute("href", COPPER_WEBCAMS);
  await expect(viewer(page).getByTestId("day-scrub-label")).toHaveText("Mon 12:00 PM");

  // Back to the present, the live picture returns.
  await page
    .getByRole("region", { name: "Snow as of the timeline" })
    .getByRole("button", { name: "Now" })
    .click();
  await expect(frame(page)).toHaveAttribute("data-view", "live");
  await expect(archived(page)).toHaveCount(0);
});

test("playing the timeline at 12x steps through yesterday's daylight frames", async ({ page }) => {
  await mockArchive(page);
  const start = new Date("2026-11-30T14:30:00.000Z"); // 7:30 AM MST, just after civil dawn.
  await page.goto(`/r/copper-mountain?t=${isoParam(start)}`);
  await openUnionPeak(page);
  await expect(archived(page)).toHaveAttribute("data-at", start.toISOString());

  await page
    .getByRole("group", { name: "Playback speed" })
    .getByRole("button", { name: "12×" })
    .click();
  await page.clock.pauseAt(at(0.1));
  await page.getByRole("button", { name: "Play timeline" }).click();

  // 50 ms at 12 timeline hours a second is 36 minutes a step; ten steps run to the early afternoon.
  const shown: number[] = [];
  for (let i = 0; i < 10; i++) {
    await page.clock.runFor(50);
    const t = await timelineAt(page);
    await expect
      .poll(async () => Math.abs((await shownAt(page)) - t), {
        message: `frame near ${new Date(t).toISOString()}`,
      })
      .toBeLessThanOrEqual(5 * MINUTE_MS);
    shown.push(await shownAt(page));
  }
  await page.getByRole("button", { name: "Pause timeline" }).click();

  expect(new Set(shown).size).toBe(shown.length);
  expect([...shown].sort((a, b) => a - b)).toEqual(shown);
  expect(shown.at(-1)! - start.getTime()).toBeGreaterThan(5 * HOUR_MS);
  await expect(archived(page).getByTestId("archive-attribution")).toBeVisible();
});

test("the viewer's own 24-hour scrub moves the picture without moving the timeline", async ({
  page,
}) => {
  await mockArchive(page);
  await page.goto("/r/copper-mountain");
  await openUnionPeak(page);
  const before = await timelineAt(page);

  const scrub = viewer(page).getByRole("slider", { name: "Last 24h" });
  const yesterdayAfternoon = new Date("2026-11-30T22:00:00.000Z"); // 3:00 PM MST
  await scrub.fill(String(yesterdayAfternoon.getTime()));
  await expect(archived(page)).toHaveAttribute("data-at", yesterdayAfternoon.toISOString());
  await expect(viewer(page).getByTestId("day-scrub-label")).toHaveText("Mon 3:00 PM");
  await scrub.press("ArrowLeft");
  await expect(archived(page)).toHaveAttribute("data-at", "2026-11-30T21:50:00.000Z");
  expect(await timelineAt(page)).toBe(before);

  await viewer(page).getByRole("button", { name: "Follow timeline" }).click();
  await expect(frame(page)).toHaveAttribute("data-view", "live");
  await expect(viewer(page).getByRole("button", { name: "Follow timeline" })).toHaveCount(0);

  // Scrubbing the snow timeline takes the picture back from the viewer's scrub.
  await scrub.fill(String(yesterdayAfternoon.getTime()));
  await expect(archived(page)).toHaveAttribute("data-at", yesterdayAfternoon.toISOString());
  await track(page).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(archived(page)).toHaveAttribute("data-at", at(-1).toISOString());
  await expect(viewer(page).getByRole("button", { name: "Follow timeline" })).toHaveCount(0);
});

test("at night, and for cameras outside the archive, the viewer stays live and says why", async ({
  page,
}) => {
  const { listed } = await mockArchive(page);
  const lastNight = new Date("2026-12-01T05:00:00.000Z"); // 10:00 PM MST
  await page.goto(`/r/copper-mountain?t=${isoParam(lastNight)}`);
  await openUnionPeak(page);
  await expect(frame(page)).toHaveAttribute("data-view", "miss");
  await expect(viewer(page).getByTestId("archive-miss")).toHaveAttribute("data-reason", "dark");
  await expect(viewer(page).getByTestId("archive-miss")).toContainText("Dark at Mon 10:00 PM");
  await expect(viewer(page).getByRole("img", { name: "Union Peak, latest frame" })).toBeVisible();

  await page
    .getByRole("region", { name: "Cameras" })
    .getByRole("button", { name: "Center Village" })
    .click();
  const other = page.getByRole("dialog", { name: "Center Village camera" });
  await expect(other.getByTestId("archive-miss")).toHaveAttribute("data-reason", "not-archived");
  await expect(other.getByTestId("day-scrub")).toHaveCount(0);
  expect(listed.every((url) => url.includes(UNION_PEAK))).toBe(true);
});
