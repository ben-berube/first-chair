import { encode } from "jpeg-js";

import { sunPosition } from "@/lib/map/sun";

// Made-up webcam frames for seeding a local archive and for tests: sky lit by the real sun position, a ridge whose
// snow cover follows the modeled depth, falling snow while it snows, and "SYNTHETIC" with the local time burned in
// so a frame can never pass for a real one. Not camera footage.

const GLYPHS: Record<string, string[]> = {
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
  "3": ["11111", "00010", "00100", "00010", "00001", "10001", "01110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
};

type Rgb = [number, number, number];

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const mix = (a: Rgb, b: Rgb, k: number): Rgb => [
  a[0] + (b[0] - a[0]) * k,
  a[1] + (b[1] - a[1]) * k,
  a[2] + (b[2] - a[2]) * k,
];
const scale = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];

/** Deterministic noise in [0, 1) from integers. */
function hash(x: number, y: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const NIGHT: Rgb = [10, 16, 32];
const ZENITH: Rgb = [62, 120, 205];
const HORIZON: Rgb = [168, 200, 236];
const DUSK: Rgb = [238, 146, 92];
const OVERCAST: Rgb = [150, 156, 168];
const ROCK: Rgb = [92, 86, 82];
const SNOW: Rgb = [236, 241, 250];
const TREES: Rgb = [28, 52, 38];

export type SyntheticFrameInput = {
  at: Date;
  lat: number;
  lng: number;
  timeZone: string;
  /** Modeled snow on the ground, which lowers the snow line. */
  depthCm?: number;
  /** Snowfall this hour, which greys the sky and fills it with flakes. */
  snowfallCmPerHour?: number;
  width?: number;
  height?: number;
  quality?: number;
};

const stampFormats = new Map<string, Intl.DateTimeFormat>();

function stamp(at: Date, timeZone: string): string {
  let f = stampFormats.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    stampFormats.set(timeZone, f);
  }
  const part = (type: string) => f.formatToParts(at).find((p) => p.type === type)?.value ?? "";
  return `SYNTHETIC ${part("month")}-${part("day")} ${part("hour")}:${part("minute")}`;
}

export function syntheticFrame(input: SyntheticFrameInput): Uint8Array {
  const width = input.width ?? 640;
  const height = input.height ?? 360;
  const data = new Uint8Array(width * height * 4);
  const { altitude } = sunPosition(input.at, input.lat, input.lng);
  const light = clamp01((altitude + 6) / 22);
  const twilight = clamp01(1 - Math.abs(altitude - 1) / 9);
  const overcast = clamp01((input.snowfallCmPerHour ?? 0) / 0.8);
  const snowLine = clamp01((input.depthCm ?? 40) / 90);
  const seed = Math.floor(input.at.getTime() / 60_000);

  const far = (x: number) =>
    height *
    (0.38 + 0.08 * Math.sin(x / 61 + 1.3) + 0.05 * Math.sin(x / 23) + 0.02 * Math.sin(x / 7));
  const near = (x: number) =>
    height * (0.63 + 0.06 * Math.sin(x / 83 + 4) + 0.03 * Math.sin(x / 29 + 2));

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const ridgeFar = far(x);
      const ridgeNear = near(x);
      let c: Rgb;
      if (y < ridgeFar) {
        const k = clamp01(y / (height * 0.5));
        let sky = mix(ZENITH, HORIZON, k);
        sky = mix(sky, DUSK, twilight * k * 0.85);
        sky = mix(sky, OVERCAST, overcast * 0.85);
        c = mix(NIGHT, sky, light);
      } else if (y < ridgeNear) {
        const depthBelowRidge = (y - ridgeFar) / (height * 0.3);
        const edge = 0.85 + 0.25 * Math.sin(x / 11) * Math.sin(x / 5 + y / 9);
        const snowy = depthBelowRidge < snowLine * edge;
        const shade = 0.6 + 0.4 * Math.sin(x / 37 + y / 19) ** 2;
        c = scale(
          snowy ? SNOW : ROCK,
          (0.12 + 0.88 * light) * (snowy ? 0.82 + 0.18 * shade : shade),
        );
      } else {
        const stand = Math.sin(x / 13) * Math.sin(y / 7 + x / 29) + Math.sin(x / 5 + y / 3) * 0.4;
        const tree = stand > 0.55 - snowLine * 0.6;
        c = scale(tree ? TREES : SNOW, (0.1 + 0.8 * light) * (0.9 + 0.1 * hash(x, y, 3)));
      }
      const i = (y * width + x) * 4;
      data[i] = c[0];
      data[i + 1] = c[1];
      data[i + 2] = c[2];
      data[i + 3] = 255;
    }
  }

  if (overcast > 0) {
    const flakes = Math.round(900 * overcast);
    for (let n = 0; n < flakes; n++) {
      const fx = Math.floor(hash(n, 7, seed) * width);
      const fy = Math.floor(hash(n, 11, seed) * height);
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const i = (Math.min(height - 1, fy + dy) * width + Math.min(width - 1, fx + dx)) * 4;
          data[i] = data[i + 1] = data[i + 2] = 245;
        }
      }
    }
  }

  const text = stamp(input.at, input.timeZone);
  const px = 2;
  const pad = 6;
  const boxW = text.length * 6 * px + pad * 2;
  const boxH = 7 * px + pad * 2;
  for (let y = 0; y < boxH; y++) {
    for (let x = 0; x < boxW; x++) {
      const i = ((y + 8) * width + (x + 8)) * 4;
      data[i] = data[i]! * 0.25;
      data[i + 1] = data[i + 1]! * 0.25;
      data[i + 2] = data[i + 2]! * 0.25;
    }
  }
  [...text].forEach((ch, k) => {
    const glyph = GLYPHS[ch] ?? GLYPHS[" "]!;
    glyph.forEach((row, gy) => {
      for (let gx = 0; gx < 5; gx++) {
        if (row[gx] !== "1") continue;
        for (let sy = 0; sy < px; sy++) {
          for (let sx = 0; sx < px; sx++) {
            const x = 8 + pad + k * 6 * px + gx * px + sx;
            const y = 8 + pad + gy * px + sy;
            const i = (y * width + x) * 4;
            data[i] = data[i + 1] = data[i + 2] = 255;
          }
        }
      }
    });
  });

  return new Uint8Array(encode({ data, width, height }, input.quality ?? 72).data);
}
