// v12 Task 12 (plan section 2, D5 A): where the Explain button goes beside a site's selection chip.

import { describe, expect, it, vi } from 'vitest';
import { BUTTON_GAP, CHIP_GAP, createChipReader, placeExplainButton } from './buttonPlacement';
import { VIEWPORT_MARGIN, type Rect } from './placement';

const viewport = { width: 1200, height: 800 };
const button = { width: 90, height: 28 };
const box = (left: number, top: number, right: number, bottom: number): Rect => ({ left, top, right, bottom });
/** One line, 300..500 across, 200..220 down. */
const line = box(300, 200, 500, 220);
const one = { rect: line, lastLine: line };
/** Three lines: the first starts at 300, the last ends at 420; the box is 100..700 across. */
const three = { rect: box(100, 200, 700, 260), lastLine: box(100, 240, 420, 260) };

const todaysSpot = (s: { rect: Rect }) => ({ left: s.rect.left, top: s.rect.bottom + BUTTON_GAP });
const buttonAt = (spot: { left: number; top: number } | null): Rect => {
  expect(spot).not.toBeNull();
  return box(spot!.left, spot!.top, spot!.left + button.width, spot!.top + button.height);
};
/** The gap between two boxes that do not overlap (the larger of the two axis gaps), or -1 if they overlap. */
function gap(a: Rect, b: Rect): number {
  const dx = Math.max(b.left - a.right, a.left - b.right);
  const dy = Math.max(b.top - a.bottom, a.top - b.bottom);
  return dx < 0 && dy < 0 ? -1 : Math.max(dx, dy);
}
function onScreen(spot: { left: number; top: number } | null): boolean {
  if (!spot) return false;
  return (
    spot.left >= 0 && spot.top >= 0 && spot.left + button.width <= viewport.width && spot.top + button.height <= viewport.height
  );
}

describe('placeExplainButton', () => {
  it("no chip → today's spot (6 px under the selection, at its left)", () => {
    expect(placeExplainButton(one, [], viewport, button)).toEqual(todaysSpot(one));
    expect(placeExplainButton(three, [], viewport, button)).toEqual(todaysSpot(three));
  });

  it("a chip that is not near today's spot changes nothing", () => {
    const farAway = box(900, 600, 1032, 648);
    expect(placeExplainButton(one, [farAway], viewport, button)).toEqual(todaysSpot(one));
  });

  it('a chip there → the next free spot: below the end', () => {
    // A chip under the selection's start only (the claude.ai / ChatGPT chips flipped below).
    const chip = box(300, 228, 400, 260);
    const spot = placeExplainButton(one, [chip], viewport, button);
    expect(spot).toEqual({ left: line.right - button.width, top: line.bottom + BUTTON_GAP });
    expect(gap(buttonAt(spot), chip)).toBeGreaterThanOrEqual(CHIP_GAP);
  });

  it('a chip under the whole selection (the Gemini app, 8 px below, centred) → above the start', () => {
    // 132 × 48, 8 px under a one-word selection, centred on it: covers both spots below.
    const word = box(400, 200, 440, 220);
    const chip = box(354, 228, 486, 276);
    const spot = placeExplainButton({ rect: word, lastLine: word }, [chip], viewport, button);
    expect(spot).toEqual({ left: 400, top: 200 - BUTTON_GAP - button.height });
    expect(gap(buttonAt(spot), chip)).toBeGreaterThanOrEqual(CHIP_GAP);
  });

  it('a chip below and one above the start → above the end', () => {
    const below = box(80, 266, 900, 300);
    const aboveStart = box(100, 140, 300, 190);
    const spot = placeExplainButton(three, [below, aboveStart], viewport, button);
    expect(spot).toEqual({ left: three.rect.right - button.width, top: three.rect.top - BUTTON_GAP - button.height });
    for (const chip of [below, aboveStart]) expect(gap(buttonAt(spot), chip)).toBeGreaterThanOrEqual(CHIP_GAP);
  });

  it('the 4 px gap holds: a chip 3 px from a spot blocks it, one 4 px away does not', () => {
    // Today's spot is 300..390 × 226..254. A chip whose left edge is 3 px past its right edge blocks it.
    const near = box(393, 226, 520, 254);
    expect(placeExplainButton(one, [near], viewport, button)).not.toEqual(todaysSpot(one));
    const clear = box(394, 226, 520, 254);
    expect(placeExplainButton(one, [clear], viewport, button)).toEqual(todaysSpot(one));
  });

  it('near the bottom, a chip above (the only side with room) → beside the chip, above, with the gap', () => {
    // The old Gemini app chip flips above a line near the bottom; a one-word selection, chip centred.
    const word = box(400, 770, 440, 790);
    const chip = box(354, 714, 486, 762);
    const spot = placeExplainButton({ rect: word, lastLine: word }, [chip], viewport, button);
    expect(spot).toEqual({ left: chip.right + CHIP_GAP, top: 770 - BUTTON_GAP - button.height });
    expect(gap(buttonAt(spot), chip)).toBeGreaterThanOrEqual(CHIP_GAP);
  });

  it('near the top, a chip below → beside the chip, below', () => {
    const word = box(400, 4, 440, 24);
    const chip = box(354, 32, 486, 80);
    const spot = placeExplainButton({ rect: word, lastLine: word }, [chip], viewport, button);
    expect(spot).toEqual({ left: chip.right + CHIP_GAP, top: 24 + BUTTON_GAP });
    expect(gap(buttonAt(spot), chip)).toBeGreaterThanOrEqual(CHIP_GAP);
  });

  it('beside the chip on the left when its right has no room', () => {
    const word = box(1080, 4, 1120, 24);
    const chip = box(1034, 32, 1166, 80);
    const spot = placeExplainButton({ rect: word, lastLine: word }, [chip], viewport, button);
    expect(spot).toEqual({ left: chip.left - CHIP_GAP - button.width, top: 24 + BUTTON_GAP });
  });

  it("fix round 1 (M2): inside a scroller's visible area, a spot over the composer below it is not taken", () => {
    // The chat scrolls in 80..720; the composer sits under it. The last line ends at 718.
    const lastLine = box(300, 697, 500, 718);
    const band = { top: 80, bottom: 720 };
    expect(placeExplainButton({ rect: lastLine, lastLine }, [], viewport, button, band)).toEqual({
      left: 300,
      top: 697 - BUTTON_GAP - button.height,
    });
    // Without a band: today's spot (the window has room).
    expect(placeExplainButton({ rect: lastLine, lastLine }, [], viewport, button)).toEqual({ left: 300, top: 724 });
    // Under a header above the box: below, not above.
    const first = box(300, 82, 500, 103);
    expect(placeExplainButton({ rect: first, lastLine: first }, [box(300, 109, 400, 140)], viewport, button, band)!.top).toBe(109);
  });

  it('fix round 3 (M6, M7): a selection about as tall as the chat box has no spot: hidden, never moved onto the words', () => {
    // 6e58d2e moved today's spot up into the window, onto the words; round 2 into the band, onto them too.
    const tall = box(300, 90, 500, 715);
    const band = { top: 80, bottom: 720 };
    expect(placeExplainButton({ rect: tall, lastLine: box(300, 694, 400, 715) }, [], viewport, button, band)).toBeNull();
  });

  it('fix round 2 (M6): a band too small for the button hides it (null)', () => {
    const word = box(300, 100, 340, 110);
    expect(placeExplainButton({ rect: word, lastLine: word }, [], viewport, button, { top: 95, bottom: 115 })).toBeNull();
  });

  it('fix round 2: nested bands, tightest first: a spot in the tightest band that has one, never covering the words', () => {
    // A code box (max-height) clipped by the chat box's bottom: what shows of it is 663..720. The word is
    // at 690..708: no spot fits in 663..720, so the chat box alone (80..720) is tried: above the word.
    const word = box(300, 690, 360, 708);
    const bands = [
      { top: 663, bottom: 720 },
      { top: 80, bottom: 720 },
    ];
    expect(placeExplainButton({ rect: word, lastLine: word }, [], viewport, button, bands)).toEqual({ left: 300, top: 690 - 6 - 28 });
    // A small code box (300..372) in the middle of the chat: below the word, outside the code box, as on a page with none.
    const inCode = box(300, 327, 360, 345);
    const inner = [
      { top: 300, bottom: 372 },
      { top: 80, bottom: 720 },
    ];
    expect(placeExplainButton({ rect: inCode, lastLine: inCode }, [], viewport, button, inner)).toEqual({ left: 300, top: 351 });
    // The tightest band wins when it has room.
    expect(placeExplainButton({ rect: inCode, lastLine: inCode }, [], viewport, button, [{ top: 300, bottom: 400 }, { top: 80, bottom: 720 }])).toEqual({
      left: 300,
      top: 351,
    });
  });

  it('fix round 3 (I2): a window-scrolled page, the words in a 60 px code box: the window band (last) puts the button below them', () => {
    // harness7: box 300..360, 20 px lines, the word on line 2 at 321..338. Round 2: 332..360, on the word.
    const word = box(300, 321, 340, 338);
    const bands = [
      { top: 300, bottom: 360 },
      { top: 0, bottom: 800 },
    ];
    expect(placeExplainButton({ rect: word, lastLine: word }, [], viewport, button, bands)).toEqual({ left: 300, top: 344 });
  });

  it('fix round 3 (I2): the 72 px case (24 px lines, line 2 at 326..345): below the words, as 6e58d2e', () => {
    const word = box(300, 326, 340, 345);
    const bands = [
      { top: 300, bottom: 372 },
      { top: 0, bottom: 800 },
    ];
    expect(placeExplainButton({ rect: word, lastLine: word }, [], viewport, button, bands)).toEqual({ left: 300, top: 351 });
  });

  it('fix round 3 (I2): a code box the window scrolled mostly out of view (a 20 px strip) still shows the button', () => {
    const word = box(300, 2, 340, 18);
    const bands = [
      { top: 0, bottom: 20 },
      { top: 0, bottom: 800 },
    ];
    expect(placeExplainButton({ rect: word, lastLine: word }, [], viewport, button, bands)).toEqual({ left: 300, top: 24 });
  });

  it('fix round 3 (M7): never on or within 6 px of the words, even as the last resort with a chip blocking the rest', () => {
    // A chat box ending at 720 (the page itself does not scroll); the words at its bottom, a chip filling the
    // row above them; no room below. Today's spot (714) is outside the box, and moving it up would cover them.
    const word = box(300, 690, 360, 708);
    const chip = box(0, 600, 1200, 688);
    expect(placeExplainButton({ rect: word, lastLine: word }, [chip], viewport, button, { top: 80, bottom: 720 })).toBeNull();
    // Every result of the other cases keeps the gap.
    for (const [sel, chips, band] of [
      [box(300, 200, 500, 220), [box(300, 228, 520, 276)], null],
      [box(400, 770, 440, 790), [box(354, 714, 486, 762)], null],
      [box(300, 327, 360, 345), [], [{ top: 300, bottom: 372 }, { top: 0, bottom: 800 }]],
    ] as const) {
      const spot = placeExplainButton({ rect: sel, lastLine: sel }, chips, viewport, button, band as never);
      expect(gap(buttonAt(spot), sel)).toBeGreaterThanOrEqual(BUTTON_GAP);
    }
  });

  it("all blocked → today's spot", () => {
    const everywhere = box(0, 0, 1200, 800);
    expect(placeExplainButton(one, [everywhere], viewport, button)).toEqual(todaysSpot(one));
  });

  it('a chip with no size is ignored', () => {
    const empty = box(300, 226, 300, 226);
    expect(placeExplainButton(one, [empty], viewport, button)).toEqual(todaysSpot(one));
  });

  it('stays on screen at each edge', () => {
    // Bottom edge: no room under the selection, so it goes above.
    const bottom = box(300, 770, 500, 790);
    const atBottom = placeExplainButton({ rect: bottom, lastLine: bottom }, [], viewport, button);
    expect(atBottom).toEqual({ left: 300, top: 770 - BUTTON_GAP - button.height });
    // Top edge: below, as today.
    const top = box(300, 0, 500, 18);
    expect(placeExplainButton({ rect: top, lastLine: top }, [], viewport, button)).toEqual({ left: 300, top: 18 + BUTTON_GAP });
    // Left and right edges: kept inside the window's margin.
    const left = box(-40, 200, 60, 220);
    expect(placeExplainButton({ rect: left, lastLine: left }, [], viewport, button)!.left).toBe(VIEWPORT_MARGIN);
    const right = box(1150, 200, 1195, 220);
    expect(placeExplainButton({ rect: right, lastLine: right }, [], viewport, button)!.left).toBe(
      viewport.width - VIEWPORT_MARGIN - button.width,
    );
    // A chip as well, at each edge: every result is on screen.
    for (const sel of [bottom, top, left, right]) {
      const chip = box(sel.left - 20, sel.bottom + 8, sel.right + 20, sel.bottom + 56);
      expect(onScreen(placeExplainButton({ rect: sel, lastLine: sel }, [chip], viewport, button))).toBe(true);
    }
  });

  it('a selection taller than the window, with every spot off screen → no spot (M7: never on the words)', () => {
    const tall = box(300, -50, 500, 900);
    expect(placeExplainButton({ rect: tall, lastLine: box(300, 880, 400, 900) }, [], viewport, button)).toBeNull();
  });
});

describe('createChipReader: a chip reader may only move the button', () => {
  it('gives the rects the site reads', () => {
    const rects = [box(1, 2, 3, 4)];
    expect(createChipReader(() => rects, () => undefined)()).toEqual(rects);
  });

  it('a site with no chip reader gives none', () => {
    expect(createChipReader(undefined, () => undefined)()).toEqual([]);
  });

  it("a reader that throws gives none, and logs one structure-only line per page load at most", () => {
    const log = vi.fn();
    const secret = 'PAGE TEXT THAT MUST NOT BE LOGGED';
    const read = createChipReader(() => {
      throw new TypeError(secret);
    }, log);
    expect(read()).toEqual([]);
    expect(read()).toEqual([]);
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
    expect(String(log.mock.calls[0]![0])).toContain('TypeError');
  });

  it('a reader that returns something odd gives none', () => {
    expect(createChipReader(() => null as never, () => undefined)()).toEqual([]);
  });
});
