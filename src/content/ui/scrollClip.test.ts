// v12 Task 12 fix rounds 1 and 2 (M2, I1, M5): the selection's vertically scrolling ancestors, so the
// Explain button hides while its words are scrolled out of any of them (under a site header or composer
// outside the chat box, or out of an inner code block that scrolls).

import { describe, expect, it } from 'vitest';
import { nestedBands, outsideBand, scrollingAncestors, visibleBand, windowScrolls } from './scrollClip';

interface Fake {
  parentElement: Fake | null;
  overflowY?: string;
  scrollHeight?: number;
  clientHeight?: number;
  clientTop?: number;
  isConnected?: boolean;
  rect?: { top: number; bottom: number; left: number; right: number };
  getBoundingClientRect?: () => { top: number; bottom: number; left: number; right: number };
}
const el = (props: Partial<Fake>, parent: Fake | null = null): Fake => {
  const e: Fake = { parentElement: parent, isConnected: true, ...props };
  e.getBoundingClientRect = () => e.rect ?? { top: 0, bottom: 0, left: 0, right: 0 };
  return e;
};
const styleOf = (e: Element) => ({ overflowY: (e as unknown as Fake).overflowY ?? 'visible' }) as CSSStyleDeclaration;
const text = (parent: Fake) => ({ parentElement: parent, nodeType: 3 }) as unknown as Node;
const asEls = (list: Fake[]) => list as unknown as Element[];

describe('scrollingAncestors', () => {
  it('every ancestor that scrolls vertically (overflow-y auto or scroll, more than 1 px to scroll), nearest first', () => {
    const root = el({});
    const chat = el({ overflowY: 'auto', scrollHeight: 3000, clientHeight: 600 }, root);
    const hidden = el({ overflowY: 'hidden', scrollHeight: 3000, clientHeight: 600 }, chat);
    const code = el({ overflowY: 'scroll', scrollHeight: 900, clientHeight: 300 }, hidden);
    const line = el({}, code);
    expect(scrollingAncestors(text(line), styleOf)).toEqual([code, chat]);
  });

  it('I1: 1 px of rounding is not a scroller (a sideways-only block: overflow-y computes to auto)', () => {
    const chat = el({ overflowY: 'auto', scrollHeight: 3000, clientHeight: 600 });
    const pre = el({ overflowY: 'auto', scrollHeight: 77, clientHeight: 76 }, chat);
    expect(scrollingAncestors(text(el({}, pre)), styleOf)).toEqual([chat]);
    const two = el({ overflowY: 'auto', scrollHeight: 78, clientHeight: 76 }, chat);
    expect(scrollingAncestors(text(el({}, two)), styleOf)).toEqual([two, chat]);
  });

  it('a box styled to scroll with nothing to scroll, overlay or hidden: not a scroller', () => {
    const chat = el({ overflowY: 'auto', scrollHeight: 2000, clientHeight: 500 });
    const fits = el({ overflowY: 'auto', scrollHeight: 300, clientHeight: 300 }, chat);
    const overlay = el({ overflowY: 'overlay', scrollHeight: 900, clientHeight: 300 }, fits);
    expect(scrollingAncestors(text(el({}, overlay)), styleOf)).toEqual([chat]);
  });

  it('none (the window scrolls): empty', () => {
    expect(scrollingAncestors(text(el({}, el({}))), styleOf)).toEqual([]);
  });

  it('a style lookup that throws gives none', () => {
    const p = el({}, el({ overflowY: 'auto', scrollHeight: 2000, clientHeight: 500 }));
    expect(
      scrollingAncestors(text(p), () => {
        throw new Error('x');
      }),
    ).toEqual([]);
  });
});

describe('visibleBand and outsideBand', () => {
  const chat = el({ clientHeight: 640, clientTop: 0, rect: { top: 80, bottom: 720, left: 0, right: 800 } });

  it("one scroller: its client area below its top border (no scrollbar)", () => {
    expect(visibleBand(asEls([chat]))).toEqual({ top: 80, bottom: 720 });
    const bordered = el({ clientHeight: 590, clientTop: 2, rect: { top: 80, bottom: 684, left: 0, right: 800 } });
    expect(visibleBand(asEls([bordered]))).toEqual({ top: 82, bottom: 672 });
  });

  it('M5: nested scrollers give the intersection of their areas', () => {
    // A code block (max-height) that has scrolled partly under the composer: only 600..720 of it shows.
    const code = el({ clientHeight: 300, clientTop: 0, rect: { top: 600, bottom: 900, left: 0, right: 800 } });
    expect(visibleBand(asEls([code, chat]))).toEqual({ top: 600, bottom: 720 });
    // Wholly under the composer: an empty band, so every word is outside.
    const under = el({ clientHeight: 60, clientTop: 0, rect: { top: 730, bottom: 790, left: 0, right: 800 } });
    const band = visibleBand(asEls([under, chat]))!;
    expect(outsideBand({ top: 740, bottom: 760 }, band)).toBe(true);
  });

  it('nestedBands: what shows of all of them, then without the nearest, and so on up to the outermost alone', () => {
    const code = el({ clientHeight: 300, clientTop: 0, rect: { top: 600, bottom: 900, left: 0, right: 800 } });
    expect(nestedBands(asEls([code, chat]))).toEqual([
      { top: 600, bottom: 720 },
      { top: 80, bottom: 720 },
    ]);
    expect(nestedBands(asEls([chat]))).toEqual([{ top: 80, bottom: 720 }]);
    expect(nestedBands([])).toEqual([]);
    const gone = el({ isConnected: false, clientHeight: 600, rect: { top: 80, bottom: 680, left: 0, right: 800 } });
    expect(nestedBands(asEls([gone, chat]))).toEqual([{ top: 80, bottom: 720 }]);
  });

  it('no scrollers, or all left the page: no band', () => {
    expect(visibleBand([])).toBeNull();
    const gone = el({ isConnected: false, clientHeight: 600, rect: { top: 80, bottom: 680, left: 0, right: 800 } });
    expect(visibleBand(asEls([gone]))).toBeNull();
    // One gone, one there: the one there.
    expect(visibleBand(asEls([gone, chat]))).toEqual({ top: 80, bottom: 720 });
  });

  it('words above or below the band are outside; words cut by its edge are not', () => {
    const area = { top: 80, bottom: 680 };
    expect(outsideBand({ top: 30, bottom: 51 }, area)).toBe(true);
    expect(outsideBand({ top: 700, bottom: 721 }, area)).toBe(true);
    expect(outsideBand({ top: 70, bottom: 91 }, area)).toBe(false);
    expect(outsideBand({ top: 300, bottom: 321 }, area)).toBe(false);
    expect(outsideBand({ top: 30, bottom: 51 }, null)).toBe(false);
  });
});

describe('windowScrolls (fix round 3, I2)', () => {
  const doc = (scrollHeight: number, clientHeight: number, html = 'visible', body = 'visible') => {
    const documentElement = { scrollHeight, clientHeight, tag: 'html', overflowY: html };
    const b = { tag: 'body', overflowY: body };
    return {
      d: { scrollingElement: documentElement, documentElement, body: b } as unknown as Document,
      styleOf: (e: Element) => ({ overflowY: (e as unknown as { overflowY: string }).overflowY }) as CSSStyleDeclaration,
    };
  };
  it('the document taller than the window, by more than 1 px: the window scrolls', () => {
    const { d, styleOf } = doc(3000, 800);
    expect(windowScrolls(d, styleOf)).toBe(true);
  });
  it('1 px of rounding, or a page that fits: it does not', () => {
    expect(windowScrolls(doc(801, 800).d, doc(801, 800).styleOf)).toBe(false);
    expect(windowScrolls(doc(800, 800).d, doc(800, 800).styleOf)).toBe(false);
  });
  it('fix round 4 (M9): a scroll range no larger than the button (3 px, or 28 px for a 28 px button) does not count', () => {
    expect(windowScrolls(doc(803, 800).d, doc(803, 800).styleOf, 28)).toBe(false);
    expect(windowScrolls(doc(828, 800).d, doc(828, 800).styleOf, 28)).toBe(false);
    expect(windowScrolls(doc(829, 800).d, doc(829, 800).styleOf, 28)).toBe(true);
  });
  it('overflow hidden on the root or <body> (a chat layout): it does not', () => {
    for (const [html, body] of [['hidden', 'visible'], ['visible', 'hidden'], ['clip', 'visible']]) {
      const { d, styleOf } = doc(3000, 800, html, body);
      expect(windowScrolls(d, styleOf)).toBe(false);
    }
  });
  it('a lookup that throws: it does not', () => {
    expect(
      windowScrolls(doc(3000, 800).d, () => {
        throw new Error('x');
      }),
    ).toBe(false);
  });
});
