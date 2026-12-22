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
// else reads it. Fix round 1 (M2): given what the selection's scrollers show (`band`), a spot must also lie
// inside it, so the button is not drawn over a header or composer outside that box. Fix round 2 (M6): the
// last resort is kept inside the band too, and when the band (or the window) is too short to hold the
// button at all there is no spot (null): the button hides rather than cover the site. Nested scrollers
// give a list of bands, tightest first (scrollClip.ts, nestedBands; it ends with the window when the
// window scrolls the page, fix round 3, I2): the spots are tried in each band in turn.
// Fix round 3 (M7), an invariant: the button is never on, or within BUTTON_GAP of, the selection. The last
// resort is today's spot only where it lies inside the widest band and keeps that gap; it is never moved
// (a move up or down onto the words is all a clamp could do there). Otherwise there is no spot (null).
// Fix round 4 (M8): a long drag usually ends near the bottom of the chat box, where neither below nor
// above has room. Only then (after every spot above and the last resort) it tries beside the end of the
// last line, in that row: 6 px right of the row's end, else 6 px left of the row's start, centred on the
// line and pushed down just enough to keep 6 px from the selected line above. The words are the
// selection's line rects (getClientRects) wherever they are given, for every spot: the spots above all
// lie 6 px outside the selection's box, so for them this changes nothing.
// Fix round 5 (live check B5, item 2): a site draws its composer and header OVER the chat, so a spot can lie
// inside the band and still be on them. `coveredAt` (coverage.ts, the browser's hit test) says what is
// covered: a spot with a covered corner or centre is blocked like one outside the band, today's spot and
// the spots beside the last line included. When none is free there is no spot: it hides, never covers.
// Round P (live re-test, item 2): a site's chip may arrive late (ChatGPT's, 1-2 s after the selection, above
// or below it), and the button then had to jump. So a caller may hand in `predicted` (the areas such a chip
// may take, blocked like a chip seen), `preferRow` (try the spots beside the selection's own row FIRST: no
// chip comes there) and `current` (the spot the button is at, kept while it is still free, so nothing that
// changes later moves it unless that very spot becomes blocked). All three are optional and generic: no
// site is named here.

import { boxCovered, type CoveredAt } from './coverage';
import { VIEWPORT_MARGIN, type Rect } from './placement';

/** Between the selection and the button (today's 6 px). */
export const BUTTON_GAP = 6;
/** The least room left between the button and a site's chip. */
export const CHIP_GAP = 4;
/** The least room left to a real chip that is the one a prediction stood for (never touching it). */
export const PREDICTED_CHIP_GAP = 2;

/** A vertical stretch of the window (a scroller's visible area). */
export interface Band {
  top: number;
  bottom: number;
}

export interface ButtonSpot {
  left: number;
  top: number;
}

/** Extra, optional inputs (round P). */
export interface PlacementExtras {
  /** Areas a chip that has not shown yet may take: a spot may not overlap one (no CHIP_GAP: it is only an estimate). */
  predicted?: readonly Rect[];
  /** Try the spots beside the selection's own row before every other. */
  preferRow?: boolean;
  /** Where the button is now (already moved with the selection): kept while it is still free. */
  current?: ButtonSpot;
}

/** A kept spot stays only while it is still beside the words (within this many px of them). */
const KEEP_NEAR = BUTTON_GAP * 2;

const hasSize = (r: Rect): boolean => r.right - r.left > 0 && r.bottom - r.top > 0;

/** `a` comes nearer than `gap` to `b` (or overlaps it). */
function tooClose(a: Rect, b: Rect, gap: number): boolean {
  return a.left < b.right + gap && a.right + gap > b.left && a.top < b.bottom + gap && a.bottom + gap > b.top;
}

/**
 * The button's top left (viewport CSS px) for a selection whose whole box is `selection.rect`, whose
 * last line is `selection.lastLine` and whose line rects are `selection.lines` (its box when not given).
 * "The start" is the selection box's left edge, "the end" the right edge of its last line (below) or of
 * its box (above, over the first line).
 */
export function placeExplainButton(
  selection: { rect: Rect; lastLine: Rect; lines?: readonly Rect[] },
  chips: readonly Rect[],
  viewport: { width: number; height: number },
  button: { width: number; height: number },
  band: Band | readonly Band[] | null = null,
  coveredAt?: CoveredAt,
  trace?: (spot: ButtonSpot, verdict: string) => void,
  extras: PlacementExtras = {},
): ButtonSpot | null {
  const { rect, lastLine } = selection;
  const words = selection.lines?.length ? selection.lines : [rect];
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
  const predicted = (extras.predicted ?? []).filter(hasSize);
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
  const bands: readonly (Band | null)[] = band === null ? [null] : 'top' in band ? [band] : band.length ? band : [null];
  const limits = (b: Band | null) => ({
    lowest: Math.max(0, b?.top ?? 0),
    highest: Math.min(viewport.height, b?.bottom ?? viewport.height),
  });
  // M7: never on, or within BUTTON_GAP of, any selected line (exactly BUTTON_GAP away is today's spot).
  const clearOfWords = (spot: ButtonSpot): boolean => !words.some((w) => tooClose(boxOf(spot), w, BUTTON_GAP));
  const fitsIn = (b: Band | null) => {
    const { lowest, highest } = limits(b);
    return (spot: ButtonSpot): boolean => spot.top >= lowest && spot.top + button.height <= highest;
  };
  // A real chip keeps CHIP_GAP, except one that is the chip a prediction stood for (it overlaps a predicted
  // area): the prediction is an estimate, so such a chip needs only PREDICTED_CHIP_GAP (2 px), never less.
  const clearOfChips = (spot: ButtonSpot): boolean =>
    !seen.some((chip) => tooClose(boxOf(spot), chip, predicted.some((p) => tooClose(chip, p, 0)) ? PREDICTED_CHIP_GAP : CHIP_GAP));
  // A predicted chip is an estimate: it blocks a spot only when the spot really overlaps it (0 px gap).
  const clearOfPredicted = (spot: ButtonSpot): boolean => !predicted.some((chip) => tooClose(boxOf(spot), chip, 0));
  const onSite = (spot: ButtonSpot): boolean => !coveredAt || !boxCovered(boxOf(spot), coveredAt);
  const firstFree = (spots: readonly ButtonSpot[]): ButtonSpot | null => {
    for (const b of bands) {
      const fits = fitsIn(b);
      for (const spot of spots) {
        const verdict = !fits(spot)
          ? 'outside what shows'
          : !clearOfWords(spot)
            ? 'on or near the words'
            : !clearOfChips(spot) || !clearOfPredicted(spot)
              ? 'near the site chip'
              : !onSite(spot)
                ? 'covered by the site'
                : 'free';
        trace?.(spot, verdict);
        if (verdict === 'free') return spot;
      }
    }
    return null;
  };
  // M8: beside the end of the last line, in its row (unclamped: a clamp could only move it onto the words).
  const row = words.filter((w) => w.top < lastLine.bottom && w.bottom > lastLine.top);
  const rowLeft = Math.min(lastLine.left, ...row.map((w) => w.left));
  const rowRight = Math.max(lastLine.right, ...row.map((w) => w.right));
  const beside = [rowRight + BUTTON_GAP, rowLeft - BUTTON_GAP - button.width]
    .filter((left) => left >= VIEWPORT_MARGIN && left + button.width <= viewport.width - VIEWPORT_MARGIN)
    .map((left) => ({ left, top: besideTop(left) }));
  // Round P: where the button is now stays while it is free and still beside the words (no jump).
  const kept = extras.current;
  if (
    kept &&
    kept.left >= VIEWPORT_MARGIN &&
    kept.left + button.width <= viewport.width - VIEWPORT_MARGIN &&
    nearWords(kept)
  ) {
    const same = firstFree([kept]);
    if (same) return same;
  }
  // Round P: a site whose chip comes late: the selection's own row first, where no chip arrives.
  if (extras.preferRow) {
    // End of the last line, then left of the first line's start, then left of the last row's start.
    const order = [beside.find((s) => s.left > rowLeft), firstStart(), beside.find((s) => s.left < rowLeft)].filter((s): s is ButtonSpot => !!s);
    const onRow = firstFree(order);
    if (onRow) return onRow;
  }
  const free = firstFree(candidates);
  if (free) return free;
  // Every spot blocked by a chip or out of what shows: today's spot (the spec's last resort), where it
  // fits in the widest band. A predicted chip area is not a chip seen, but it still blocks it.
  const widest = fitsIn(bands[bands.length - 1] ?? null);
  if (widest(today) && clearOfWords(today) && onSite(today) && clearOfPredicted(today)) return today;
  return firstFree(beside);

  /** Left of the first selected line, centred on it, pushed up to keep BUTTON_GAP from every line below it that is near sideways. */
  function firstStart(): ButtonSpot | null {
    const first = words[0]!;
    const sameRow = words.filter((w) => w.top < first.bottom && w.bottom > first.top);
    const left = Math.min(first.left, ...sameRow.map((w) => w.left)) - BUTTON_GAP - button.width;
    if (left < VIEWPORT_MARGIN) return null;
    let top = first.top + (first.bottom - first.top - button.height) / 2;
    for (const w of words) {
      if (w.top >= first.bottom - 1 && w.left < left + button.width + BUTTON_GAP && w.right + BUTTON_GAP > left) {
        top = Math.min(top, w.top - BUTTON_GAP - button.height);
      }
    }
    return { left, top };
  }

  /** The spot is within KEEP_NEAR of a selected line. */
  function nearWords(spot: ButtonSpot): boolean {
    const box = boxOf(spot);
    return words.some((w) => tooClose(box, w, KEEP_NEAR));
  }

  /** Centred on the last line, pushed down to keep BUTTON_GAP under every selected line above it that is near sideways. */
  function besideTop(left: number): number {
    let top = lastLine.top + (lastLine.bottom - lastLine.top - button.height) / 2;
    for (const w of words) {
      if (w.top < lastLine.top && w.left < left + button.width + BUTTON_GAP && w.right + BUTTON_GAP > left) {
        top = Math.max(top, w.bottom + BUTTON_GAP);
      }
    }
    return top;
  }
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
