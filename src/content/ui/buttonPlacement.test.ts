// v12 Task 12 (plan section 2, D5 A): where the Explain button goes beside a site's selection chip.

import { describe, expect, it, vi } from 'vitest';
import { BUTTON_GAP, CHIP_GAP, PREDICTED_CHIP_GAP, createChipReader, placeExplainButton } from './buttonPlacement';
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

  it('fix round 3 (M6, M7): a selection about as tall as the chat box is never moved onto the words', () => {
    // 6e58d2e moved today's spot up into the window, onto the words; round 2 into the band, onto them too.
    const tall = box(300, 90, 500, 715);
    const band = { top: 80, bottom: 720 };
    // Fix round 4 (M8): with room beside its last row, it goes there (right of the box: no line rects given).
    const spot = placeExplainButton({ rect: tall, lastLine: box(300, 694, 400, 715) }, [], viewport, button, band);
    expect(spot).toEqual({ left: 500 + BUTTON_GAP, top: 694 + (21 - button.height) / 2 });
    expect(gap(buttonAt(spot), tall)).toBeGreaterThanOrEqual(BUTTON_GAP);
    // As wide as the window too: no spot (hidden).
    const full = box(20, 90, 1190, 715);
    expect(placeExplainButton({ rect: full, lastLine: box(20, 694, 400, 715) }, [], viewport, button, band)).toBeNull();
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

describe('fix round 4 (M8): beside the end of the last line, when nothing above or below has room', () => {
  const chatBox = { top: 80, bottom: 720 };
  /** The reviewer's case: a drag from above the chat box down to y 700, its last line short ("Ships pass"). */
  const lines = [box(100, 110, 1000, 640), box(100, 658, 1000, 676), box(100, 682, 180, 700)];
  const tall = { rect: box(100, 110, 1000, 700), lastLine: lines[2]!, lines };
  /** Every selected line keeps at least BUTTON_GAP from the button (the invariant, on line rects). */
  const clearOfLines = (spot: ButtonSpotLike, ls: readonly Rect[]) => ls.every((l) => gap(buttonAt(spot), l) >= BUTTON_GAP);
  type ButtonSpotLike = { left: number; top: number } | null;

  it('the 700/720 case: right of the last line, 6 px off it, pushed down to keep 6 px under the line above', () => {
    // Before: below (706..734) and above (76..104) are both outside the chat box, so it hid.
    const spot = placeExplainButton(tall, [], viewport, button, chatBox);
    expect(spot).toEqual({ left: 180 + BUTTON_GAP, top: 676 + BUTTON_GAP });
    expect(clearOfLines(spot, lines)).toBe(true);
    expect(spot!.top + button.height).toBeLessThanOrEqual(chatBox.bottom);
  });

  it('a one-line row with room above: centred on the last line', () => {
    // The line above ends far to the left, so it does not push the button down.
    const ls = [box(100, 110, 1000, 640), box(100, 658, 150, 676), box(100, 682, 300, 700)];
    const spot = placeExplainButton({ rect: box(100, 110, 1000, 700), lastLine: ls[2]!, lines: ls }, [], viewport, button, chatBox);
    expect(spot).toEqual({ left: 306, top: 682 + (18 - button.height) / 2 });
    expect(clearOfLines(spot, ls)).toBe(true);
  });

  it('a last line that runs to the right edge: the mirror, left of where its row starts', () => {
    const ls = [box(100, 110, 1150, 640), box(100, 658, 1150, 676), box(400, 682, 1190, 700)];
    const spot = placeExplainButton({ rect: box(100, 110, 1190, 700), lastLine: ls[2]!, lines: ls }, [], viewport, button, chatBox);
    expect(spot).toEqual({ left: 400 - BUTTON_GAP - button.width, top: 682 });
    expect(clearOfLines(spot, ls)).toBe(true);
  });

  it('the row is the whole last row: a fragment before the last one counts for the mirror', () => {
    // "Ships <b>pass</b>": two rects in the last row; the mirror goes left of the first.
    const ls = [box(100, 110, 1150, 640), box(100, 658, 1150, 676), box(400, 682, 600, 700), box(600, 682, 1190, 700)];
    const spot = placeExplainButton({ rect: box(100, 110, 1190, 700), lastLine: ls[3]!, lines: ls }, [], viewport, button, chatBox);
    expect(spot).toEqual({ left: 400 - BUTTON_GAP - button.width, top: 682 });
  });

  it('a full-width last line: no room on either side, so still hidden', () => {
    const ls = [box(20, 110, 1150, 676), box(20, 682, 1190, 700)];
    expect(placeExplainButton({ rect: box(20, 110, 1190, 700), lastLine: ls[1]!, lines: ls }, [], viewport, button, chatBox)).toBeNull();
  });

  it('pushed down past the band: hidden (the last line ends too near the bottom)', () => {
    const ls = [box(100, 110, 1000, 691), box(100, 697, 180, 715)];
    expect(placeExplainButton({ rect: box(100, 110, 1000, 715), lastLine: ls[1]!, lines: ls }, [], viewport, button, chatBox)).toBeNull();
  });

  it('a chip there blocks it (4 px), and then the mirror is tried', () => {
    const chip = box(606, 670, 760, 712);
    const ls = [box(100, 110, 1000, 640), box(400, 658, 1000, 676), box(400, 682, 600, 700)];
    const spot = placeExplainButton({ rect: box(100, 110, 1000, 700), lastLine: ls[2]!, lines: ls }, [chip], viewport, button, chatBox);
    // Right of the line blocked by the chip; left of the row (304..394) is clear of every line.
    expect(spot).toEqual({ left: 400 - BUTTON_GAP - button.width, top: 682 + (18 - button.height) / 2 });
    expect(gap(buttonAt(spot), chip)).toBeGreaterThanOrEqual(CHIP_GAP);
    expect(clearOfLines(spot, ls)).toBe(true);
  });

  it('only after every other spot and the last resort: a case that showed before is unchanged', () => {
    // Room below: below the start, as before, even with line rects given.
    const ls = [box(100, 300, 1000, 318), box(100, 324, 180, 342)];
    expect(placeExplainButton({ rect: box(100, 300, 1000, 342), lastLine: ls[1]!, lines: ls }, [], viewport, button, chatBox)).toEqual({
      left: 100,
      top: 348,
    });
  });

  it('the invariant holds over a sweep: every spot clear of every selected line, inside the band, clear of chips', () => {
    for (let end = 600; end <= 719; end += 7) {
      for (const lastRight of [180, 600, 1100, 1192]) {
        for (const chips of [[], [box(lastRight + 2, end - 30, lastRight + 140, end + 12)], [box(0, end - 120, 1200, end - 40)]]) {
          const ls = [box(100, 110, 1150, end - 42), box(100, end - 40, 1150, end - 22), box(100, end - 18, lastRight, end)];
          const spot = placeExplainButton({ rect: box(100, 110, 1150, end), lastLine: ls[2]!, lines: ls }, chips, viewport, button, chatBox);
          if (!spot) continue;
          expect(clearOfLines(spot, ls)).toBe(true);
          expect(spot.top).toBeGreaterThanOrEqual(chatBox.top);
          expect(spot.top + button.height).toBeLessThanOrEqual(chatBox.bottom);
          for (const c of chips) expect(gap(buttonAt(spot), c)).toBeGreaterThanOrEqual(CHIP_GAP);
        }
      }
    }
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

// Fix round 5 (live check B5, item 2): the site's composer and header are drawn over the chat. The caller
// hands in what is covered; a spot with a covered sample point is blocked like one outside the band.
describe('placeExplainButton: the composer and the header are blocked area', () => {
  const composerTop = 510;
  const headerBottom = 45;
  const covered = (x: number, y: number): boolean => y >= composerTop || y < headerBottom;
  const coveredBox = (b: Rect) => b.bottom > composerTop || b.top < headerBottom;

  it('the spot below would land on the composer: it goes above instead, 0 px on the composer', () => {
    const sel = { rect: box(300, 480, 500, 500), lastLine: box(300, 480, 500, 500) };
    const spot = placeExplainButton(sel, [], viewport, button, null, covered);
    expect(coveredBox(buttonAt(spot))).toBe(false);
    expect(spot).toEqual({ left: 300, top: 480 - BUTTON_GAP - button.height });
  });

  it('with the site chip above the selection too, it goes beside the chip, never on the composer', () => {
    const sel = { rect: box(300, 480, 500, 500), lastLine: box(300, 480, 500, 500) };
    const chip = box(300, 440, 420, 474);
    const spot = placeExplainButton(sel, [chip], viewport, button, null, covered);
    // Below is on the composer, above is on the chip: right of the chip, in the row above the words.
    expect(spot).toEqual({ left: chip.right + CHIP_GAP, top: 480 - BUTTON_GAP - button.height });
    expect(coveredBox(buttonAt(spot))).toBe(false);
    expect(gap(buttonAt(spot), chip)).toBeGreaterThanOrEqual(CHIP_GAP);
  });

  it('every spot blocked: it hides rather than cover', () => {
    const sel = { rect: box(100, 60, 1100, 500), lastLine: box(100, 480, 1100, 500) };
    expect(placeExplainButton(sel, [], viewport, button, null, () => true)).toBeNull();
  });

  it("every spot blocked but the one beside the last line: it is taken; blocked too, nothing", () => {
    const sel = { rect: box(300, 480, 500, 500), lastLine: box(300, 480, 500, 500) };
    // A chip wide enough to block the rows above and below it, the composer under the words (y >= 500).
    const chip = box(20, 420, 1190, 470);
    const under500 = (_x: number, y: number) => y >= 500;
    expect(placeExplainButton(sel, [chip], viewport, button, null, (_x, y) => y >= 505)).toEqual({ left: 506, top: 476 });
    // The same, with the band under the composer: the beside spot reaches y 504, covered: no spot at all.
    expect(placeExplainButton(sel, [chip], viewport, button, null, under500)).toBeNull();
  });

  it('an ordinary selection mid-chat is placed exactly as before', () => {
    const mid = { rect: box(300, 200, 500, 220), lastLine: box(300, 200, 500, 220) };
    expect(placeExplainButton(mid, [], viewport, button, null, covered)).toEqual(placeExplainButton(mid, [], viewport, button));
    const chip = box(300, 228, 520, 276);
    expect(placeExplainButton(mid, [chip], viewport, button, null, covered)).toEqual(placeExplainButton(mid, [chip], viewport, button));
  });

  it('a spot is judged by its box, so one that only touches the header with a corner is blocked', () => {
    const sel = { rect: box(300, 60, 500, 80), lastLine: box(300, 60, 500, 80) };
    // Above would be 60-6-28 = 26: inside the header (covered). Below is free.
    expect(placeExplainButton(sel, [], viewport, button, null, covered)).toEqual({ left: 300, top: 86 });
    const spotAbove = { left: 300, top: 26 };
    expect(coveredBox(buttonAt(spotAbove))).toBe(true);
  });
});

// Round P (live re-test, item 2): ChatGPT's chip arrives ~1 s late, above OR below the selection. A site that
// says so hands in the areas its chip may take (`predicted`) and asks for the selection's own row first
// (`preferRow`); a spot that is already free is kept (`current`), so a late chip never makes the button jump.
describe('placeExplainButton with a late chip (round P)', () => {
  /** The areas a 170 × 30 chip may take: 38 px above the first line's top, or mirrored under the last line. */
  const predictedFor = (s: { rect: Rect; lastLine: Rect }): Rect[] => [
    box(s.rect.left, s.rect.top - 38, s.rect.left + 170, s.rect.top - 8),
    box(s.rect.left, s.lastLine.bottom + 8, s.rect.left + 170, s.lastLine.bottom + 38),
  ];
  const rowEnd = (s: { rect: Rect; lastLine: Rect }) => ({ left: s.lastLine.right + BUTTON_GAP, top: s.lastLine.top + (s.lastLine.bottom - s.lastLine.top - button.height) / 2 });
  const rowOptions = (s: { rect: Rect; lastLine: Rect }) => ({ preferRow: true, predicted: predictedFor(s) });

  it('a one-line selection: the first spot is beside the end of the row, not below or above', () => {
    expect(placeExplainButton(one, [], viewport, button, null, undefined, undefined, rowOptions(one))).toEqual(rowEnd(one));
  });

  it('a three-line selection: beside the end of the last line (the line above ends before it)', () => {
    const lines = [box(300, 200, 700, 220), box(100, 220, 400, 240), box(100, 240, 420, 260)];
    const sel3 = { rect: box(100, 200, 700, 260), lastLine: lines[2]!, lines };
    const spot = placeExplainButton(sel3, [], viewport, button, null, undefined, undefined, rowOptions(sel3));
    expect(spot).toEqual(rowEnd(sel3));
  });

  it('a three-line selection whose row end would sit in the chip area below: left of the first line instead', () => {
    // The line above the last runs past its end, so the row-end spot is pushed down into the predicted chip below.
    const lines = [box(300, 200, 600, 220), box(100, 220, 700, 240), box(100, 240, 420, 260)];
    const sel3 = { rect: box(100, 200, 700, 260), lastLine: lines[2]!, lines };
    const spot = placeExplainButton(sel3, [], viewport, button, null, undefined, undefined, { preferRow: true, predicted: [box(300, 162, 470, 192), box(300, 268, 470, 298)] });
    expect(spot).toEqual({ left: 300 - BUTTON_GAP - button.width, top: 186 });
    for (const area of [box(300, 162, 470, 192), box(300, 268, 470, 298)]) expect(gap(buttonAt(spot), area)).toBeGreaterThanOrEqual(CHIP_GAP);
  });

  it('a chip that then lands above or below leaves that spot alone, and the spot is clear of it', () => {
    const spot = placeExplainButton(one, [], viewport, button, null, undefined, undefined, rowOptions(one));
    for (const area of predictedFor(one)) {
      expect(gap(buttonAt(spot), area)).toBeGreaterThanOrEqual(CHIP_GAP);
      expect(placeExplainButton(one, [area], viewport, button, null, undefined, undefined, rowOptions(one))).toEqual(spot);
    }
  });

  it('the row end has no room: beside the start of the row, to its left', () => {
    const wide = { rect: box(1000, 200, 1190, 220), lastLine: box(1000, 200, 1190, 220) };
    expect(placeExplainButton(wide, [], viewport, button, null, undefined, undefined, rowOptions(wide))).toEqual({
      left: 1000 - BUTTON_GAP - button.width,
      top: 196,
    });
  });

  it('neither row spot has room: the normal spots, never in a predicted chip area', () => {
    const full = { rect: box(10, 200, 1190, 220), lastLine: box(10, 200, 1190, 220) };
    const areas = predictedFor(full);
    const spot = placeExplainButton(full, [], viewport, button, null, undefined, undefined, { preferRow: true, predicted: areas });
    if (spot) for (const area of areas) expect(gap(buttonAt(spot), area)).toBeGreaterThanOrEqual(CHIP_GAP);
  });

  it('predicted areas alone block spots (no preferRow): today\'s spot moves off the predicted chip below', () => {
    const spot = placeExplainButton(one, [], viewport, button, null, undefined, undefined, { predicted: predictedFor(one) });
    expect(spot).not.toEqual(todaysSpot(one));
    for (const area of predictedFor(one)) expect(gap(buttonAt(spot), area)).toBeGreaterThanOrEqual(CHIP_GAP);
  });

  it("with nothing predicted and no preferRow the answer is exactly today's", () => {
    expect(placeExplainButton(one, [], viewport, button, null, undefined, undefined, {})).toEqual(todaysSpot(one));
    expect(placeExplainButton(one, [], viewport, button, null, undefined, undefined, undefined)).toEqual(todaysSpot(one));
  });

  it('a current spot that is still free is kept, even when the usual first choice is different', () => {
    const current = { left: 300, top: 226 }; // today's spot
    const spot = placeExplainButton(one, [], viewport, button, null, undefined, undefined, { preferRow: true, current });
    expect(spot).toEqual(current);
  });

  it('a current spot a chip now covers is not kept: the button moves', () => {
    const current = { left: 300, top: 226 };
    const chip = box(300, 228, 470, 258);
    const spot = placeExplainButton(one, [chip], viewport, button, null, undefined, undefined, { current });
    expect(spot).not.toEqual(current);
    expect(gap(buttonAt(spot), chip)).toBeGreaterThanOrEqual(CHIP_GAP);
  });

  it('a current spot on the words, outside the band or covered is not kept', () => {
    expect(placeExplainButton(one, [], viewport, button, null, undefined, undefined, { current: { left: 320, top: 200 } })).toEqual(todaysSpot(one));
    expect(placeExplainButton(one, [], viewport, button, { top: 0, bottom: 240 }, undefined, undefined, { current: { left: 300, top: 226 } })).not.toEqual({ left: 300, top: 226 });
    expect(placeExplainButton(one, [], viewport, button, null, (_x, y) => y >= 226 && y < 254, undefined, { current: { left: 300, top: 226 } })).not.toEqual({ left: 300, top: 226 });
  });

  // Fix round 1: real text rects are 18-24 px tall, not the 20 px that sat on the 4 px boundary. A PREDICTED chip
  // is an estimate and blocks only a real overlap; a real chip keeps its 4 px gap.
  describe.each([18, 22, 24])('with %i px line rects', (h) => {
    const mk = (top: number, left: number, right: number) => box(left, top, right, top + h);
    const oneLine = { rect: mk(200, 300, 500), lastLine: mk(200, 300, 500) };
    const lines3 = [mk(200, 300, 700), mk(200 + h, 100, 400), mk(200 + 2 * h, 100, 420)];
    const threeLines = { rect: box(100, 200, 700, 200 + 3 * h), lastLine: lines3[2]!, lines: lines3 };
    const rowSpot = (s: { lastLine: Rect }) => ({ left: s.lastLine.right + BUTTON_GAP, top: s.lastLine.top + (h - button.height) / 2 });
    const firstLine = (s: { rect: Rect; lines?: Rect[] }) => s.lines?.[0] ?? s.rect;
    const predictedOf = (s: { rect: Rect; lastLine: Rect; lines?: Rect[] }): Rect[] => {
      const f = firstLine(s);
      return [box(f.left, f.top - 38, f.left + 170, f.top - 8), box(f.left, s.lastLine.bottom + 8, f.left + 170, s.lastLine.bottom + 38)];
    };
    for (const [name, sel] of [['one line', oneLine], ['three lines', threeLines]] as const) {
      it(`${name}: the first spot is beside the row end, and a real chip landing above or below leaves it`, () => {
        const extras = { preferRow: true, predicted: predictedOf(sel) };
        const spot = placeExplainButton(sel, [], viewport, button, null, undefined, undefined, extras);
        expect(spot).toEqual(rowSpot(sel));
        for (const chip of predictedOf(sel)) {
          expect(placeExplainButton(sel, [chip], viewport, button, null, undefined, undefined, { ...extras, current: spot! })).toEqual(spot);
        }
      });
    }
    it('a spot that really overlaps a predicted area is still rejected', () => {
      const area = box(oneLine.rect.right + 2, 150, oneLine.rect.right + 200, 260);
      const spot = placeExplainButton(oneLine, [], viewport, button, null, undefined, undefined, { preferRow: true, predicted: [area] });
      expect(spot).not.toEqual(rowSpot(oneLine));
      if (spot) expect(gap(buttonAt(spot), area)).toBeGreaterThanOrEqual(0);
    });
    it('a real chip 1 px from the row spot, inside a predicted area, moves it (never touching a chip)', () => {
      const row = rowSpot(oneLine);
      const chip = box(row.left + button.width + 1, row.top - 5, row.left + button.width + 120, row.top + 40);
      const area = box(row.left + button.width + 1, chip.top, chip.right + 10, chip.bottom);
      const extras = { preferRow: true, predicted: [area] };
      const spot = placeExplainButton(oneLine, [chip], viewport, button, null, undefined, undefined, { ...extras, current: row });
      expect(spot).not.toEqual(row);
      if (spot) expect(gap(buttonAt(spot), chip)).toBeGreaterThanOrEqual(PREDICTED_CHIP_GAP);
      const near = box(row.left + button.width + PREDICTED_CHIP_GAP, chip.top, chip.right, chip.bottom);
      expect(placeExplainButton(oneLine, [near], viewport, button, null, undefined, undefined, extras)).toEqual(row);
    });
    it('a real chip far from any prediction still gets its 4 px gap', () => {
      const extras = { preferRow: true, predicted: predictedOf(oneLine) };
      const row = rowSpot(oneLine);
      const chip = box(row.left + button.width + 3, row.top - 10, row.left + button.width + 120, row.top + 40);
      const spot = placeExplainButton(oneLine, [chip], viewport, button, null, undefined, undefined, extras);
      expect(spot).not.toEqual(row);
      if (spot) expect(gap(buttonAt(spot), chip)).toBeGreaterThanOrEqual(CHIP_GAP);
    });
  });
});
