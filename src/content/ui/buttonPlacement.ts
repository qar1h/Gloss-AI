// Where the floating Explain button goes (v12 Task 12, plan section 2, D5 A). Pure: the selection's
// rects, the site's selection chips, the window and the button's size in; a spot out.
//
// Each site shows a chip of its own on a selection (claude.ai's "Reply", ChatGPT's "Ask ChatGPT", the
// Gemini app's "Ask Gemini"), and the Gemini app's sits right under the selection, where the button
// went. So the button tries, in order: below the start (today's spot), below the end, above the start,
// above the end, and takes the first that keeps CHIP_GAP from every chip and is inside the window.
// When none of those is free (a chip on the only side with room: near the window's top or bottom edge,
// where the Gemini app's chip flips), it tries beside each chip in the same two rows, below first:
// right of it, then left of it. When still none is, or the site shows no chip, it goes to today's spot.
// Sideways it is always kept inside the window's margin. A chip can only ever move the button: nothing
// else reads it. Fix round 1 (M2): given the visible area of the selection's scroller (`band`), a spot must
// also lie inside it, so the button is not drawn over a header or composer outside that box.

import { VIEWPORT_MARGIN, type Rect } from './placement';

/** Between the selection and the button (today's 6 px). */
export const BUTTON_GAP = 6;
/** The least room left between the button and a site's chip. */
export const CHIP_GAP = 4;

export interface ButtonSpot {
  left: number;
  top: number;
}

const hasSize = (r: Rect): boolean => r.right - r.left > 0 && r.bottom - r.top > 0;

/** `a` comes nearer than `gap` to `b` (or overlaps it). */
function tooClose(a: Rect, b: Rect, gap: number): boolean {
  return a.left < b.right + gap && a.right + gap > b.left && a.top < b.bottom + gap && a.bottom + gap > b.top;
}

/**
 * The button's top left (viewport CSS px) for a selection whose whole box is `selection.rect` and
 * whose last line is `selection.lastLine`. "The start" is the selection box's left edge, "the end" the
 * right edge of its last line (below) or of its box (above, over the first line).
 */
export function placeExplainButton(
  selection: { rect: Rect; lastLine: Rect },
  chips: readonly Rect[],
  viewport: { width: number; height: number },
  button: { width: number; height: number },
  band: { top: number; bottom: number } | null = null,
): ButtonSpot {
  const { rect, lastLine } = selection;
  const clampLeft = (left: number): number =>
    Math.max(VIEWPORT_MARGIN, Math.min(left, viewport.width - VIEWPORT_MARGIN - button.width));
  const below = rect.bottom + BUTTON_GAP;
  const above = rect.top - BUTTON_GAP - button.height;
  const today: ButtonSpot = { left: clampLeft(rect.left), top: below };
  const candidates: ButtonSpot[] = [
    today,
    { left: clampLeft(lastLine.right - button.width), top: below },
    { left: clampLeft(rect.left), top: above },
    { left: clampLeft(rect.right - button.width), top: above },
  ];
  const seen = chips.filter(hasSize);
  for (const top of [below, above]) {
    for (const chip of seen) {
      candidates.push({ left: clampLeft(chip.right + CHIP_GAP), top }, { left: clampLeft(chip.left - CHIP_GAP - button.width), top });
    }
  }
  const boxOf = (spot: ButtonSpot): Rect => ({
    left: spot.left,
    top: spot.top,
    right: spot.left + button.width,
    bottom: spot.top + button.height,
  });
  const lowest = Math.max(0, band?.top ?? 0);
  const highest = Math.min(viewport.height, band?.bottom ?? viewport.height);
  const inWindow = (spot: ButtonSpot): boolean => spot.top >= lowest && spot.top + button.height <= highest;
  const free = candidates.find((spot) => inWindow(spot) && !seen.some((chip) => tooClose(boxOf(spot), chip, CHIP_GAP)));
  if (free) return free;
  // Every spot blocked or off screen: today's spot, kept inside the window.
  return { left: today.left, top: Math.max(0, Math.min(today.top, viewport.height - button.height)) };
}

/**
 * The site's chip reader, made safe to call on every frame: it may only move the button, so a reader
 * that throws (or gives something that is not a list) gives no chips, and today's spot. One line per
 * page load at most says so, with the error's name only (never its message, which could hold page text).
 */
export function createChipReader(
  read: (() => readonly Rect[]) | undefined,
  log: (line: string) => void = (line) => console.info(line),
): () => Rect[] {
  let logged = false;
  return () => {
    if (!read) return [];
    try {
      const rects = read();
      return Array.isArray(rects) ? [...rects] : [];
    } catch (error) {
      if (!logged) {
        logged = true;
        const name = error instanceof Error ? error.name : typeof error;
        log(`[gloss-ai] the site's selection chip could not be read (${name}); the Explain button goes to its usual spot.`);
      }
      return [];
    }
  };
}
