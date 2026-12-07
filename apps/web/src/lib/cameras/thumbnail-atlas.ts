import type { CameraKind } from "@firstchair/adapters";

/** One billboard card in atlas pixels: the frame inside a border, with a tail pointing down at the camera's spot. */
export const CARD = { width: 192, height: 108, border: 4, radius: 12, tail: 16 } as const;
export const SLOT_HEIGHT = CARD.height + CARD.tail;
/** The card's share of the icon's height; deck.gl sizes an icon by its full height, tail included. */
export const CARD_SHARE = CARD.height / SLOT_HEIGHT;
const GAP = 4;
const COLUMNS = 4;

export type IconSlot = {
  x: number;
  y: number;
  width: number;
  height: number;
  anchorY: number;
  mask: false;
};

/** A slot per camera, in rows of four. The tail's tip is the anchor, so the card stands on the camera's spot. */
export function atlasLayout(
  ids: readonly string[],
  columns = COLUMNS,
): { width: number; height: number; mapping: Record<string, IconSlot> } {
  const rows = Math.max(1, Math.ceil(ids.length / columns));
  const mapping: Record<string, IconSlot> = {};
  ids.forEach((id, i) => {
    mapping[id] = {
      x: (i % columns) * (CARD.width + GAP),
      y: Math.floor(i / columns) * (SLOT_HEIGHT + GAP),
      width: CARD.width,
      height: SLOT_HEIGHT,
      anchorY: SLOT_HEIGHT,
      mask: false,
    };
  });
  return {
    width: columns * (CARD.width + GAP) - GAP,
    height: rows * (SLOT_HEIGHT + GAP) - GAP,
    mapping,
  };
}

const CAMERA_GLYPH = [
  "M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z",
  "M15 13a3 3 0 1 1-6 0 3 3 0 0 1 6 0z",
];
const VIDEO_GLYPH = [
  "m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5",
  "M4 6h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z",
];

const FRAME_BORDER = "rgba(255, 255, 255, 0.92)";
const GLYPH_BORDER = "rgba(160, 172, 190, 0.85)";
const GLYPH_FILL = "#0b0d12";
const GLYPH_STROKE = "#c7cfdb";

function cardPath(): Path2D {
  const { width: w, height: h, radius: r, tail } = CARD;
  const p = new Path2D();
  p.roundRect(0, 0, w, h, r);
  p.moveTo(w / 2 - tail, h - 1);
  p.lineTo(w / 2, h + tail);
  p.lineTo(w / 2 + tail, h - 1);
  p.closePath();
  return p;
}

/** What deck.gl's IconLayer takes as a prepacked atlas: a new object per version so it uploads the texture again. */
export type AtlasImage = { data: HTMLCanvasElement; width: number; height: number };

/**
 * The billboard cards for one resort's cameras on one canvas, a fixed slot per camera. A refreshed frame is drawn over
 * its slot in place, so the atlas never grows: one canvas, and one texture deck.gl replaces (and frees) per version.
 */
export class ThumbnailAtlas {
  readonly mapping: Record<string, IconSlot>;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly card = cardPath();
  private version = 0;
  private image: AtlasImage | null = null;

  constructor(cameras: readonly { id: string; kind: CameraKind }[]) {
    const layout = atlasLayout(cameras.map((c) => c.id));
    this.mapping = layout.mapping;
    this.canvas = document.createElement("canvas");
    this.canvas.width = layout.width;
    this.canvas.height = layout.height;
    this.ctx = this.canvas.getContext("2d")!;
    for (const c of cameras) this.drawGlyph(c.id, c.kind);
  }

  /** The current atlas for deck.gl; the same object until a slot is redrawn. */
  current(): AtlasImage {
    this.image ??= { data: this.canvas, width: this.canvas.width, height: this.canvas.height };
    return this.image;
  }

  get revision(): number {
    return this.version;
  }

  /** Draws `frame` into the camera's card, cropped to fill it. */
  drawFrame(id: string, frame: CanvasImageSource & { width: number; height: number }) {
    const slot = this.mapping[id];
    if (!slot) return;
    const { ctx } = this;
    const { width: w, height: h, border: b, radius: r } = CARD;
    this.inSlot(slot, () => {
      ctx.fillStyle = FRAME_BORDER;
      ctx.fill(this.card);
      ctx.beginPath();
      ctx.roundRect(b, b, w - 2 * b, h - 2 * b, r - b);
      ctx.clip();
      const scale = Math.max((w - 2 * b) / frame.width, (h - 2 * b) / frame.height);
      const dw = frame.width * scale;
      const dh = frame.height * scale;
      ctx.drawImage(frame, (w - dw) / 2, (h - dh) / 2, dw, dh);
    });
  }

  /** A camera glyph for kinds with no still, and for a still before its first frame arrives. */
  drawGlyph(id: string, kind: CameraKind) {
    const slot = this.mapping[id];
    if (!slot) return;
    const { ctx } = this;
    const { width: w, height: h, border: b, radius: r } = CARD;
    this.inSlot(slot, () => {
      ctx.fillStyle = GLYPH_BORDER;
      ctx.fill(this.card);
      ctx.fillStyle = GLYPH_FILL;
      ctx.beginPath();
      ctx.roundRect(b, b, w - 2 * b, h - 2 * b, r - b);
      ctx.fill();
      const size = h * 0.5;
      ctx.translate(w / 2 - size / 2, h / 2 - size / 2);
      ctx.scale(size / 24, size / 24);
      ctx.strokeStyle = GLYPH_STROKE;
      ctx.lineWidth = 2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      for (const d of kind === "jpeg" ? CAMERA_GLYPH : VIDEO_GLYPH) ctx.stroke(new Path2D(d));
    });
  }

  private inSlot(slot: IconSlot, draw: () => void) {
    const { ctx } = this;
    ctx.save();
    ctx.clearRect(slot.x, slot.y, slot.width, slot.height);
    ctx.translate(slot.x, slot.y);
    draw();
    ctx.restore();
    this.version += 1;
    this.image = null;
  }
}
