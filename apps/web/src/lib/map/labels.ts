import type { DrapedLabel } from "./drape";

export const LABEL_SIZE = { lift: 13, run: 11 } as const;

/** Rough advance of a sans-serif glyph as a share of its font size; boxes only need to be close. */
const GLYPH_WIDTH = 0.58;
const PAD_PX = 6;

export type ScreenPoint = { x: number; y: number };
type Box = { x0: number; y0: number; x1: number; y1: number };

export function labelSize(label: DrapedLabel): number {
  return label.feature.kind === "lift" ? LABEL_SIZE.lift : LABEL_SIZE.run;
}

export function labelBox(label: DrapedLabel, at: ScreenPoint): Box {
  const size = labelSize(label);
  const halfW = (label.text.length * size * GLYPH_WIDTH) / 2 + PAD_PX;
  const halfH = (size * 1.3) / 2 + PAD_PX / 2;
  return { x0: at.x - halfW, y0: at.y - halfH, x1: at.x + halfW, y1: at.y + halfH };
}

const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/**
 * The labels that fit on screen without overlapping, highest priority first. `project` gives a label's screen
 * position, or null when it is behind the camera.
 */
export function declutterLabels(
  labels: readonly DrapedLabel[],
  project: (label: DrapedLabel) => ScreenPoint | null,
  viewport: { width: number; height: number },
): DrapedLabel[] {
  const placed: Box[] = [];
  const out: DrapedLabel[] = [];
  const ordered = [...labels].sort((a, b) => b.priority - a.priority);
  for (const label of ordered) {
    const at = project(label);
    if (!at || at.x < 0 || at.y < 0 || at.x > viewport.width || at.y > viewport.height) continue;
    const box = labelBox(label, at);
    if (placed.some((p) => overlaps(p, box))) continue;
    placed.push(box);
    out.push(label);
  }
  return out;
}
