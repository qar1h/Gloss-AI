import { describe, expect, it } from 'vitest';
import {
  MAX_HEIGHT,
  MAX_HEIGHT_FRACTION,
  MIN_THREAD_HEIGHT,
  NARROW_WIDTH,
  POPUP_WIDTH,
  SHEET_HEIGHT_FRACTION,
  SHEET_WIDTH,
  VIEWPORT_MARGIN,
  placePopup,
  viewportSize,
  type Placement,
  type PopupAnchor,
  type Rect,
} from './placement';

const box = (top: number, bottom: number, left = 50, right = left + 40): Rect => ({ top, bottom, left, right });
/** A one-line highlight (its last line is itself), with no message rect unless given. */
const anchor = (top: number, bottom: number, left = 50, message: Rect | null = null): PopupAnchor => ({
  rect: box(top, bottom, left),
  lastLine: box(top, bottom, left),
  message,
});
/** The chrome as measured at open: header 44 (P1), footer with the follow-up box hidden. */
const CHROME = { header: 44, footer: 51 };
/** P1's footer, measured with the box showing: the largest footer seen. */
const BIG_CHROME = { header: 44, footer: 119 };

/** The popup's box at its full height (it is content-sized, never taller than maxHeight). */
function boxOf(p: Placement, viewport: { height: number }): { top: number; bottom: number } {
  const top = p.top ?? viewport.height - (p.bottom ?? 0) - p.maxHeight;
  return { top, bottom: top + p.maxHeight };
}

function expectOnScreen(p: Placement, viewport: { width: number; height: number }, label: string): void {
  const b = boxOf(p, viewport);
  expect(b.top, label).toBeGreaterThanOrEqual(VIEWPORT_MARGIN - 1e-9);
  expect(b.bottom, label).toBeLessThanOrEqual(viewport.height - VIEWPORT_MARGIN + 1e-9);
  expect(p.left, label).toBeGreaterThanOrEqual(VIEWPORT_MARGIN);
  expect(p.left + p.width, label).toBeLessThanOrEqual(viewport.width - VIEWPORT_MARGIN);
}

describe('placePopup: sizes (spec)', () => {
  it('constants are the spec values', () => {
    expect(POPUP_WIDTH).toBe(420);
    expect(MAX_HEIGHT_FRACTION).toBe(0.6);
    expect(MAX_HEIGHT).toBe(560);
    expect(NARROW_WIDTH).toBe(720);
    expect(SHEET_WIDTH).toBe(480);
    expect(SHEET_HEIGHT_FRACTION).toBe(0.4);
    expect(MIN_THREAD_HEIGHT).toBe(80);
  });

  it('max height is 60 % and never above 560', () => {
    expect(placePopup(anchor(100, 120), { width: 1200, height: 800 }, CHROME).maxHeight).toBe(480);
    expect(placePopup(anchor(100, 120), { width: 1200, height: 1200 }, CHROME).maxHeight).toBe(560);
    expect(placePopup(anchor(10, 20), { width: 1200, height: 700 }, CHROME).maxHeight).toBeCloseTo(420);
  });

  it('a 555 × 800 window gives a 389 px popup (70 % of the width, rounded)', () => {
    const p = placePopup(anchor(100, 120), { width: 555, height: 800 }, CHROME);
    expect(p.width).toBe(389);
    expect(p.mode).toBe('below');
  });

  it('below 720 px the width is never under 280', () => {
    expect(placePopup(anchor(100, 120), { width: 490, height: 800 }, CHROME).width).toBe(343);
    expect(placePopup(anchor(100, 120), { width: 719, height: 800 }, CHROME).width).toBe(503);
    expect(placePopup(anchor(100, 120), { width: 720, height: 800 }, CHROME).width).toBe(420);
  });
});

describe('placePopup: beside the answer (D1 C)', () => {
  // A chat column from 300 to 900 in a 1600 window: 700 px to its right, 300 to its left.
  const message = box(50, 2000, 300, 900);

  it('beside the answer when the margin fits 420 px, level with the highlight', () => {
    const p = placePopup(anchor(200, 220, 400, message), { width: 1600, height: 900 }, CHROME);
    expect(p).toEqual({ mode: 'side', left: 908, width: 420, top: 200, bottom: null, maxHeight: 540 });
  });

  it('G2: never on the left: a margin wide enough only on the left gives below', () => {
    const left = box(50, 2000, 700, 1300); // 700 px on the left, 300 on the right
    const p = placePopup(anchor(200, 220, 800, left), { width: 1600, height: 900 }, CHROME);
    expect(p.mode).toBe('below');
    expect(p.top).toBe(226);
  });

  it('G2: the live case (1536 wide, the answer ends at 1322, 214 px to its right): below, not over the sidebar', () => {
    const column = box(0, 3000, 450, 1322); // 450 on its left: enough for the old left-side option (436)
    // A word at the right end of a line, and one near the left of it.
    for (const left of [1250, 450]) {
      const p = placePopup(anchor(300, 320, left, column), { width: 1536, height: 800 }, CHROME);
      expect(p.mode).toBe('below');
    }
  });

  it('G2: above, not on the left, when the highlight is low and the left margin fits', () => {
    const left = box(0, 3000, 700, 1300);
    expect(placePopup(anchor(740, 760, 800, left), { width: 1600, height: 800 }, CHROME).mode).toBe('above');
  });

  it('below when it does not fit (the margin needs 420 + 2 × 8 px)', () => {
    const tight = box(50, 2000, 300, 1600 - 435); // 435 px on the right: one short
    const p = placePopup(anchor(200, 220, 400, tight), { width: 1600, height: 900 }, CHROME);
    expect(p.mode).toBe('below');
    expect(p.top).toBe(226);
    const fits = box(50, 2000, 300, 1600 - 436);
    expect(placePopup(anchor(200, 220, 400, fits), { width: 1600, height: 900 }, CHROME).mode).toBe('side');
  });

  it('below when there is no message rect', () => {
    expect(placePopup(anchor(200, 220, 400, null), { width: 1600, height: 900 }, CHROME).mode).toBe('below');
  });

  it('a highlight near the bottom: its bottom edge level with the highlight, fully on screen', () => {
    const viewport = { width: 1600, height: 900 };
    const p = placePopup(anchor(800, 820, 400, message), viewport, CHROME);
    expect(p.mode).toBe('side');
    expect(p.top).toBeNull();
    expect(p.bottom).toBe(80);
    expectOnScreen(p, viewport, 'near the bottom');
  });
});

describe('placePopup: below and above (v10 cases, adapted)', () => {
  it('opens below the highlight when there is room', () => {
    expect(placePopup(anchor(100, 120), { width: 1200, height: 800 }, CHROME)).toEqual({
      mode: 'below',
      left: 50,
      width: 420,
      top: 126,
      bottom: null,
      maxHeight: 480,
    });
  });

  it('below the highlight\'s LAST line', () => {
    const multi: PopupAnchor = { rect: box(100, 180, 40, 600), lastLine: box(160, 180, 40, 200), message: null };
    expect(placePopup(multi, { width: 1200, height: 800 }, CHROME).top).toBe(186);
  });

  it('v1 bug: a highlight near the bottom of the screen opens the popup above it, fully on screen', () => {
    expect(placePopup(anchor(740, 760), { width: 1200, height: 800 }, CHROME)).toEqual({
      mode: 'above',
      left: 50,
      width: 420,
      top: null,
      bottom: 66,
      maxHeight: 480,
    });
  });

  it('prefers below whenever it has the minimum height, even if above has more', () => {
    const p = placePopup(anchor(400, 420), { width: 1200, height: 800 }, CHROME);
    expect(p.top).toBe(426);
    expect(p.maxHeight).toBe(366);
    // 175 px is the minimum here (44 + 51 + 80): 174 below goes above.
    expect(placePopup(anchor(592, 612), { width: 1200, height: 800 }, CHROME).mode).toBe('above');
    expect(placePopup(anchor(591, 611), { width: 1200, height: 800 }, CHROME)).toMatchObject({ mode: 'below', maxHeight: 175 });
  });

  it('a selection taller than the screen gets an overlay at the top', () => {
    expect(placePopup(anchor(-100, 900), { width: 1200, height: 800 }, CHROME)).toMatchObject({
      mode: 'overlay',
      top: 8,
      bottom: null,
      maxHeight: 480,
    });
  });

  it('keeps the popup inside a window just over the sheet width', () => {
    expect(placePopup(anchor(100, 120, 400), { width: 500, height: 800 }, CHROME)).toMatchObject({ width: 350, left: 142 });
    expect(placePopup(anchor(100, 120, 0), { width: 500, height: 800 }, CHROME)).toMatchObject({ left: 8 });
  });

  it('is always fully on screen, wherever the highlight is (even partly off screen)', () => {
    for (const viewport of [
      { width: 800, height: 600 },
      { width: 1600, height: 900 },
      { width: 635, height: 618 },
      { width: 400, height: 500 },
    ]) {
      for (let top = -200; top <= viewport.height + 150; top += 10) {
        for (const height of [16, 60, 300]) {
          for (const message of [null, box(-500, 3000, 300, 900)]) {
            for (const chrome of [CHROME, BIG_CHROME]) {
              const p = placePopup(anchor(top, top + height, 350, message), viewport, chrome);
              expectOnScreen(p, viewport, `${viewport.width}x${viewport.height} top ${top} height ${height} ${p.mode}`);
            }
          }
        }
      }
    }
  });
});

describe('placePopup: the footer is never clipped', () => {
  it('the max height always leaves the measured header and footer plus MIN_THREAD_HEIGHT, when the window has the room', () => {
    for (const viewport of [
      { width: 1200, height: 800 },
      { width: 1200, height: 320 },
      { width: 635, height: 618 },
      { width: 360, height: 400 },
      { width: 360, height: 260 },
      { width: 1600, height: 300 },
    ]) {
      for (const chrome of [CHROME, BIG_CHROME, { header: 60, footer: 200 }]) {
        const needed = chrome.header + chrome.footer + MIN_THREAD_HEIGHT;
        const room = viewport.height - 2 * VIEWPORT_MARGIN;
        for (let top = -50; top <= viewport.height + 50; top += 7) {
          for (const message of [null, box(0, 2000, 500, 700)]) {
            const p = placePopup(anchor(top, top + 20, 520, message), viewport, chrome);
            const label = `${viewport.width}x${viewport.height} ${JSON.stringify(chrome)} top ${top} ${p.mode}`;
            expect(p.maxHeight, label).toBeGreaterThanOrEqual(Math.min(needed, room) - 1e-9);
            expectOnScreen(p, viewport, label);
          }
        }
      }
    }
  });

  it('the 60 % cap gives way to the measured minimum in a short window', () => {
    // 0.6 × 320 = 192 < 44 + 119 + 80 = 243.
    const p = placePopup(anchor(10, 20), { width: 1200, height: 320 }, BIG_CHROME);
    expect(p.maxHeight).toBe(243);
  });
});

describe('placePopup: the sheet (below 480 px, D2 B)', () => {
  it('below 480 px it is a sheet docked to the bottom, the full width minus 8 px margins, 40 % tall', () => {
    expect(placePopup(anchor(100, 120), { width: 470, height: 800 }, CHROME)).toEqual({
      mode: 'sheet',
      left: 8,
      width: 454,
      top: null,
      bottom: 8,
      maxHeight: 320,
    });
  });

  it('at the top when the highlight is in the bottom half', () => {
    expect(placePopup(anchor(500, 520), { width: 470, height: 800 }, CHROME)).toMatchObject({
      mode: 'sheet',
      top: 8,
      bottom: null,
    });
  });

  it('a sheet even with room beside the message (a narrow window has none)', () => {
    expect(placePopup(anchor(100, 120, 50, box(0, 900, 0, 20)), { width: 479, height: 800 }, CHROME).mode).toBe('sheet');
  });

  it('a 360 × 400 window keeps the whole popup on screen', () => {
    const viewport = { width: 360, height: 400 };
    for (let top = -100; top <= 500; top += 10) {
      for (const chrome of [CHROME, BIG_CHROME]) {
        const p = placePopup(anchor(top, top + 20, 30), viewport, chrome);
        expect(p.mode).toBe('sheet');
        expectOnScreen(p, viewport, `top ${top}`);
        // 40 % is 160, under the chrome's minimum: the minimum wins, so the footer is whole.
        expect(p.maxHeight).toBe(chrome.header + chrome.footer + MIN_THREAD_HEIGHT);
      }
    }
  });
});

describe("placePopup: P1's narrow cases (635 × 618, 2026-12-13)", () => {
  const viewport = { width: 635, height: 618 };
  // P1 saw these popups at top 277 (the Gemini app) and 303 (ChatGPT): the selection's bottom was 6 px above.
  for (const [site, selectionTop, popupTop] of [
    ['the Gemini app', 250, 277],
    ['ChatGPT', 277, 303],
  ] as const) {
    it(`${site}, selection top ${selectionTop}: 70 % of 635 wide, below, and the thread gets the room left`, () => {
      const p = placePopup(anchor(selectionTop, popupTop - 6, 24), viewport, CHROME);
      expect(p.mode).toBe('below');
      expect(p.width).toBe(445); // 444.5, rounded
      expect(p.top).toBe(popupTop);
      expect(p.maxHeight).toBe(618 - 8 - popupTop);
      const thread = p.maxHeight - CHROME.header - CHROME.footer;
      expect(thread).toBeGreaterThanOrEqual(MIN_THREAD_HEIGHT);
      // More than P1 saw (170 and 144 with the box showing): the box is hidden at open.
      expect(thread).toBeGreaterThan(site === 'ChatGPT' ? 144 : 170);
      // Even with P1's footer (the box showing) the thread keeps its minimum.
      expect(p.maxHeight - BIG_CHROME.header - BIG_CHROME.footer).toBeGreaterThanOrEqual(MIN_THREAD_HEIGHT);
      expectOnScreen(p, viewport, site);
    });
  }
});

describe('viewportSize: client width, not inner width', () => {
  it('uses the root element\'s client size, which leaves out a page scrollbar', () => {
    const doc = { documentElement: { clientWidth: 1185, clientHeight: 785 } };
    const win = { innerWidth: 1200, innerHeight: 800 };
    expect(viewportSize(doc, win)).toEqual({ width: 1185, height: 785 });
  });

  it('falls back to the inner size where there is no client size', () => {
    expect(viewportSize({ documentElement: { clientWidth: 0, clientHeight: 0 } }, { innerWidth: 1200, innerHeight: 800 })).toEqual({
      width: 1200,
      height: 800,
    });
    expect(viewportSize({ documentElement: null }, { innerWidth: 640, innerHeight: 480 })).toEqual({ width: 640, height: 480 });
  });

  it('a popup at the right edge never sits under the scrollbar', () => {
    const viewport = viewportSize({ documentElement: { clientWidth: 1185, clientHeight: 800 } }, { innerWidth: 1200, innerHeight: 800 });
    const p = placePopup(anchor(100, 120, 1150), viewport, CHROME);
    expect(p.left + p.width).toBe(1185 - 8);
  });
});

describe('placePopup at the reader\'s size (Task 9: remembered, the height a maximum; conflict 12 as changed 2026-12-19)', () => {
  const V = { width: 1200, height: 800 };
  const SIZE = { width: 320, height: 250 };

  it('the same D1 rules, at that width, with the height as the maximum', () => {
    const below = placePopup(anchor(100, 120), V, CHROME, SIZE);
    expect(below).toEqual({ mode: 'below', left: 50, width: 320, top: 126, bottom: null, maxHeight: 250 });
    // Beside the answer: the margin only has to hold 320 + 16 now.
    const message = box(0, 2000, 300, 860);
    expect(placePopup(anchor(200, 220, 400, message), V, CHROME, SIZE).mode).toBe('side');
    expect(placePopup(anchor(200, 220, 400, message), V, CHROME).mode).toBe('below'); // 420 + 16 does not fit
  });

  it('the height is a maximum: below when below holds the minimum and has more room than above, capped by the room there', () => {
    // Near the top: below has 800 - 8 - 66 = 726, under the reader's 750; above has 26, under the minimum (175).
    const below = placePopup(anchor(40, 60), V, CHROME, { width: 320, height: 750 });
    expect(below.mode).toBe('below');
    expect(below.maxHeight).toBe(726);
    expectOnScreen(below, V, 'below, shorter than the reader\'s height');
  });

  it('G2 (nit B): with a saved height, below only when it holds all of it; else the side with more room', () => {
    // Below has 800 - 8 - 566 = 226, under the reader's 250 but over the minimum; above has 526.
    const high = placePopup(anchor(540, 560), V, CHROME, SIZE);
    expect(high.mode).toBe('above');
    expect(high.maxHeight).toBe(250);
    expectOnScreen(high, V, 'above, more room than below');
    // Without a saved size the same highlight still opens below (it has the minimum).
    const plain = placePopup(anchor(540, 560), V, CHROME);
    expect(plain.mode).toBe('below');
    expect(plain.maxHeight).toBe(226);
    // Below holds the whole saved height: below, as before.
    expect(placePopup(anchor(300, 320), V, CHROME, SIZE).mode).toBe('below');
    // Below short of the height but with MORE room than above: stays below.
    const mid = placePopup(anchor(300, 320), V, CHROME, { width: 320, height: 520 });
    expect(mid.mode).toBe('below'); // 800 - 8 - 326 = 466 below, 286 above
    expect(mid.maxHeight).toBe(466);
    // The live case: a very wide saved popup low on the screen, 90 px of thread below, ~400 above.
    const wide = placePopup(anchor(560, 580), { width: 1600, height: 800 }, CHROME, { width: 1200, height: 560 });
    expect(wide.mode).toBe('above');
  });

  it('a long context line (`extra`) takes the room there is and never decides that a side has none (G3 fix round 1, I1)', () => {
    const long = { ...CHROME, extra: 91 }; // the minimum 175; 266 with the line in full
    const short = { width: 1200, height: 560 };
    const size = { width: 280, height: 200 };
    // Below has 560 - 8 - 336 = 216: the minimum, not the whole line. It stays below, although above has more (296).
    const low = placePopup(anchor(310, 330), short, long, size, 'below');
    expect([low.mode, low.maxHeight]).toEqual(['below', 216]);
    // A window where neither side holds the whole line: still never over the highlight.
    const tiny = { width: 1200, height: 440 };
    for (const keep of [null, 'below', 'above'] as const) {
      const p = placePopup(anchor(205, 227), tiny, long, null, keep); // above 191, below 199
      expect(p.mode, String(keep)).toBe(keep ?? 'below');
      expect(p.maxHeight).toBeGreaterThanOrEqual(175);
    }
    // With room the cap grows for the whole line, over the reader's 200 (as any chrome does).
    expect(placePopup(anchor(100, 120), V, long, size).maxHeight).toBe(266);
    expect(placePopup(anchor(100, 120), V, CHROME, size).maxHeight).toBe(200);
  });

  it('an overlay never grows for the long line (`extra`): its box is the one without it (G3 fix round 2, R1)', () => {
    const viewport = { width: 546, height: 480 };
    const chrome = { header: 103, footer: 121 }; // the minimum 304, over 60 % of the window (288)
    for (const size of [null, { width: 382, height: 200 }, { width: 382, height: 560 }]) {
      const plain = placePopup(anchor(230, 252), viewport, chrome, size);
      expect(plain.mode).toBe('overlay');
      expect(placePopup(anchor(230, 252), viewport, { ...chrome, extra: 54 }, size)).toEqual(plain);
    }
    expect(placePopup(anchor(230, 252), viewport, { ...chrome, extra: 54 }).maxHeight).toBe(304);
  });

  it('G2: keep still wins over the more-room rule', () => {
    const kept = placePopup(anchor(540, 560), V, CHROME, SIZE, 'below');
    expect(kept.mode).toBe('below');
    expect(kept.maxHeight).toBe(226);
  });

  it('above when below has less than the minimum; the overlay holds it too', () => {
    const above = placePopup(anchor(600, 620), V, CHROME, SIZE); // below: 800 - 8 - 626 = 166 < 175
    expect(above.mode).toBe('above');
    expect(above.maxHeight).toBe(250);
    expectOnScreen(above, V, 'above at the reader\'s size');
    const tall = placePopup(anchor(10, 790), V, CHROME, { width: 320, height: 700 });
    expect(tall.mode).toBe('overlay');
    expect(tall.maxHeight).toBe(700);
    expectOnScreen(tall, V, 'overlay at the reader\'s size');
  });

  it('never under chrome + MIN_THREAD_HEIGHT (the footer is never clipped), never past the window', () => {
    expect(placePopup(anchor(100, 120), V, BIG_CHROME, { width: 320, height: 200 }).maxHeight).toBe(44 + 119 + MIN_THREAD_HEIGHT);
    // Clamped to this window (for this open only): the width to the window minus its margins, the
    // height to the room below (it is a maximum).
    expect(placePopup(anchor(100, 120), V, CHROME, { width: 3000, height: 3000 })).toMatchObject({
      mode: 'below',
      width: 1200 - 2 * VIEWPORT_MARGIN,
      maxHeight: 800 - 8 - 126,
    });
    const overlay = placePopup(anchor(10, 790), V, CHROME, { width: 3000, height: 3000 });
    expect(overlay.maxHeight).toBe(800 - 2 * VIEWPORT_MARGIN);
  });

  it('a sheet ignores it', () => {
    const sheet = placePopup(anchor(100, 120), { width: 400, height: 800 }, CHROME, SIZE);
    expect(sheet.mode).toBe('sheet');
    expect(sheet.width).toBe(400 - 2 * VIEWPORT_MARGIN);
    expect(sheet).toEqual(placePopup(anchor(100, 120), { width: 400, height: 800 }, CHROME));
  });
});
