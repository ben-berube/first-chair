import { getResort } from "@firstchair/resorts";
import { describe, expect, it } from "vitest";

import copperFile from "../cameras/copper-mountain.json" with { type: "json" };
import { inferCameraKind, youtubeVideoId } from "./camera-kind.ts";
import {
  archivedCameras,
  CAMERA_SLUGS,
  cameraById,
  camerasFor,
  parseCameraFile,
} from "./cameras.ts";

const COLORADO_FIVE = ["arapahoe-basin", "copper-mountain", "eldora", "steamboat", "winter-park"];

/** Great-circle distance in kilometers. */
function km([lng1, lat1]: readonly number[], [lng2, lat2]: readonly number[]): number {
  const rad = Math.PI / 180;
  const a =
    Math.sin(((lat2! - lat1!) * rad) / 2) ** 2 +
    Math.cos(lat1! * rad) * Math.cos(lat2! * rad) * Math.sin(((lng2! - lng1!) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(a));
}

describe("camera registry", () => {
  it("catalogues the Colorado five", () => {
    expect(CAMERA_SLUGS).toEqual(COLORADO_FIVE);
    for (const slug of COLORADO_FIVE) expect(camerasFor(slug).length).toBeGreaterThan(0);
    expect(camerasFor("alta")).toEqual([]);
  });

  it("strips the placement notes from what it serves", () => {
    for (const camera of COLORADO_FIVE.flatMap(camerasFor)) {
      expect(camera).not.toHaveProperty("placement");
    }
  });

  it("keeps camera ids unique across resorts", () => {
    const ids = COLORADO_FIVE.flatMap(camerasFor).map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  describe.each(COLORADO_FIVE)("%s", (slug) => {
    const resort = getResort(slug)!;
    const cameras = camerasFor(slug);

    it("places every camera on the resort, between its base and summit", () => {
      for (const camera of cameras) {
        const [, , elevation] = camera.position;
        expect(km(camera.position, resort.center), camera.id).toBeLessThan(8);
        expect(elevation, camera.id).toBeGreaterThan(resort.elevation.base - 150);
        expect(elevation, camera.id).toBeLessThan(resort.elevation.summit + 50);
      }
    });

    it("credits and links back to the resort's own webcam page", () => {
      for (const camera of cameras) {
        expect(new URL(camera.attributionUrl).hostname, camera.id).toBe(
          new URL(resort.webcamsUrl!).hostname,
        );
        expect(camera.attribution, camera.id).toMatch(/^© /);
      }
    });

    it("declares a kind its URL agrees with", () => {
      for (const camera of cameras) {
        const inferred = inferCameraKind(camera.url);
        if (inferred) expect(camera.kind, camera.id).toBe(inferred);
        if (camera.kind === "youtube") expect(youtubeVideoId(camera.url), camera.id).not.toBeNull();
      }
    });
  });

  it("has at least four Copper cams, on Union Peak, at the bases, and mid-mountain", () => {
    const copper = getResort("copper-mountain")!;
    const cams = new Map(camerasFor("copper-mountain").map((c) => [c.id, c]));
    expect(cams.size).toBeGreaterThanOrEqual(4);

    const peak = cams.get("copper-mountain-union-peak")!;
    expect(Math.abs(peak.position[2] - copper.elevation.summit)).toBeLessThan(20);

    for (const id of ["copper-mountain-center-village", "copper-mountain-super-bee"]) {
      expect(Math.abs(cams.get(id)!.position[2] - copper.elevation.base), id).toBeLessThan(30);
    }

    const solitudeStation: [number, number] = [-106.15615, 39.48377];
    for (const id of ["copper-mountain-excelerator", "copper-mountain-snow-stake"]) {
      expect(km(cams.get(id)!.position, solitudeStation), id).toBeLessThan(0.2);
    }
  });
});

describe("snapshot archive allowlist", () => {
  it("archives Copper's summit cam and only cameras that opt in", () => {
    const archived = archivedCameras().map((c) => c.id);
    expect(archived).toContain("copper-mountain-union-peak");
    for (const camera of COLORADO_FIVE.flatMap(camerasFor)) {
      expect(archived.includes(camera.id), camera.id).toBe(camera.archive === true);
    }
  });

  it("looks a camera up by id across resorts", () => {
    expect(cameraById("eldora-alpenglow")?.resortSlug).toBe("eldora");
    expect(cameraById("nope")).toBeUndefined();
  });
});

describe("parseCameraFile", () => {
  const [entry] = copperFile;
  const without = (key: string) => {
    const copy: Record<string, unknown> = { ...entry };
    delete copy[key];
    return [copy];
  };

  it("accepts a valid entry", () => {
    expect(parseCameraFile("copper-mountain", [entry])).toHaveLength(1);
  });

  it.each(["position", "attribution", "attributionUrl", "placement", "url", "kind"])(
    "fails a camera with no %s",
    (key) => {
      expect(() => parseCameraFile("copper-mountain", without(key))).toThrow(
        new RegExp(`copper-mountain: camera list failed validation[\\s\\S]*→ at \\[0\\]\\.${key}`),
      );
    },
  );

  it("fails a position off the map or without an elevation", () => {
    expect(() =>
      parseCameraFile("copper-mountain", [{ ...entry, position: [-106.17, 39.46] }]),
    ).toThrow(/at \[0\]\.position/);
    expect(() =>
      parseCameraFile("copper-mountain", [{ ...entry, position: [-206.17, 39.46, 3700] }]),
    ).toThrow(/at \[0\]\.position\[0\]/);
  });

  it("fails a camera filed under another resort, a reused id, or an unprefixed id", () => {
    expect(() => parseCameraFile("eldora", [entry])).toThrow(/must be "eldora"/);
    expect(() => parseCameraFile("copper-mountain", [entry, entry])).toThrow(/duplicate id/);
    expect(() => parseCameraFile("copper-mountain", [{ ...entry, id: "union-peak" }])).toThrow(
      /must start with "copper-mountain-"/,
    );
  });

  it("fails a kind its URL contradicts, and a refresh interval on anything but a still", () => {
    expect(() =>
      parseCameraFile("copper-mountain", [
        { ...entry, url: "https://www.youtube.com/embed/vyWAzJAWv4w" },
      ]),
    ).toThrow(/the URL looks like youtube, not jpeg/);
    expect(() =>
      parseCameraFile("copper-mountain", [
        { ...entry, kind: "youtube", url: "https://www.youtube.com/embed/vyWAzJAWv4w" },
      ]),
    ).toThrow(/at \[0\]\.refreshSeconds/);
    expect(() => parseCameraFile("copper-mountain", without("refreshSeconds"))).toThrow(
      /a jpeg camera needs a refresh interval/,
    );
  });

  it("fails an archive flag on a kind with no still to grab", () => {
    expect(
      parseCameraFile("copper-mountain", [{ ...entry, archive: true }])[0]?.archive,
    ).toBe(true);
    expect(() =>
      parseCameraFile("copper-mountain", [
        {
          ...entry,
          kind: "youtube",
          url: "https://www.youtube.com/embed/vyWAzJAWv4w",
          refreshSeconds: undefined,
          archive: true,
        },
      ]),
    ).toThrow(/a youtube camera has no still to archive/);
  });

  it("fails plain http, which an https page would block as mixed content", () => {
    expect(() =>
      parseCameraFile("copper-mountain", [{ ...entry, url: "http://cams.example.com/a.jpg" }]),
    ).toThrow(/at \[0\]\.url/);
  });
});

describe("inferCameraKind", () => {
  it.each([
    ["https://www.youtube.com/embed/vyWAzJAWv4w", "youtube"],
    ["https://youtu.be/vyWAzJAWv4w", "youtube"],
    ["https://stream.resortcams.com/live/cam1.stream/playlist.m3u8", "hls"],
    ["https://cam.example.com/mjpg/video.mjpg", "mjpeg"],
    ["https://cam.example.com/axis-cgi/mjpg/video.cgi", "mjpeg"],
    ["https://cam.example.com/?action=stream", "mjpeg"],
    ["https://cams.winterparkresort.com/best-western-cam.jpg", "jpeg"],
    ["https://img.hdrelay.com/frames/fb469125/default/last.jpg", "jpeg"],
    ["https://watch.hdrelay.io/api/public/poster/cam_copper_mountain___union_1", "jpeg"],
    ["https://manage.hdrelay.com/snapshot/59703a85?size=800x450", "jpeg"],
    ["https://watch.hdrelay.io/player.html?cam=cam_x", "iframe"],
    ["https://player.brownrice.com/embed/rrsacoppermidchair", "iframe"],
    ["https://cams.example.com/live", null],
    ["not a url", null],
  ])("%s is %s", (url, kind) => {
    expect(inferCameraKind(url)).toBe(kind);
  });
});

describe("youtubeVideoId", () => {
  it.each([
    ["https://www.youtube.com/embed/vyWAzJAWv4w", "vyWAzJAWv4w"],
    ["https://www.youtube.com/watch?v=jGS0j-viJmM&t=1", "jGS0j-viJmM"],
    ["https://www.youtube.com/live/Dt_WhmxV0yE", "Dt_WhmxV0yE"],
    ["https://youtu.be/yj-5Q1vBMaA", "yj-5Q1vBMaA"],
    ["https://www.youtube-nocookie.com/embed/HfX4H3MSwXs", "HfX4H3MSwXs"],
    ["https://www.youtube.com/@WPResort/streams", null],
    ["https://vimeo.com/embed/vyWAzJAWv4w", null],
  ])("%s is %s", (url, id) => {
    expect(youtubeVideoId(url)).toBe(id);
  });
});
