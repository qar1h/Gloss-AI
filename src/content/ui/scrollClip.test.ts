// v12 Task 12 fix round 1 (M2): the selection's nearest scrolling container, so the Explain button hides
// while its words are scrolled out of that box (under a site header or composer outside it).

import { describe, expect, it } from 'vitest';
import { nearestScroller, outsideScroller, scrollerArea } from './scrollClip';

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

describe('nearestScroller', () => {
  it('finds the nearest ancestor that scrolls (overflow-y auto or scroll, content taller than the box)', () => {
    const root = el({});
    const scroller = el({ overflowY: 'auto', scrollHeight: 3000, clientHeight: 600 }, root);
    const inner = el({ overflowY: 'hidden', scrollHeight: 3000, clientHeight: 600 }, scroller);
    const p = el({}, inner);
    expect(nearestScroller(text(p), styleOf)).toBe(scroller);
    const scrollY = el({ overflowY: 'scroll', scrollHeight: 900, clientHeight: 600 }, root);
    expect(nearestScroller(text(el({}, scrollY)), styleOf)).toBe(scrollY);
  });

  it('skips a box styled to scroll that has nothing to scroll', () => {
    const outer = el({ overflowY: 'auto', scrollHeight: 2000, clientHeight: 500 });
    const fits = el({ overflowY: 'auto', scrollHeight: 300, clientHeight: 300 }, outer);
    expect(nearestScroller(text(el({}, fits)), styleOf)).toBe(outer);
  });

  it('none (the window scrolls): null', () => {
    const p = el({}, el({}));
    expect(nearestScroller(text(p), styleOf)).toBeNull();
  });

  it('a style lookup that throws gives null', () => {
    const p = el({}, el({ overflowY: 'auto', scrollHeight: 2000, clientHeight: 500 }));
    expect(
      nearestScroller(text(p), () => {
        throw new Error('x');
      }),
    ).toBeNull();
  });
});

describe('scrollerArea and outsideScroller', () => {
  const box = el({ overflowY: 'auto', scrollHeight: 3000, clientHeight: 600, clientTop: 0, rect: { top: 80, bottom: 680, left: 0, right: 800 } });

  it('the visible area is the box below its top border, as tall as its client height (no scrollbar)', () => {
    expect(scrollerArea(box as unknown as Element)).toEqual({ top: 80, bottom: 680 });
    const bordered = el({ clientHeight: 590, clientTop: 2, rect: { top: 80, bottom: 684, left: 0, right: 800 } });
    expect(scrollerArea(bordered as unknown as Element)).toEqual({ top: 82, bottom: 672 });
  });

  it('a scroller that left the page gives no area', () => {
    const gone = el({ isConnected: false, clientHeight: 600, rect: { top: 80, bottom: 680, left: 0, right: 800 } });
    expect(scrollerArea(gone as unknown as Element)).toBeNull();
    expect(scrollerArea(null)).toBeNull();
  });

  it('words above or below the area are outside; words cut by its edge are not', () => {
    const area = { top: 80, bottom: 680 };
    expect(outsideScroller({ top: 30, bottom: 51 }, area)).toBe(true); // under a header above the box
    expect(outsideScroller({ top: 700, bottom: 721 }, area)).toBe(true); // under a composer below it
    expect(outsideScroller({ top: 70, bottom: 91 }, area)).toBe(false); // cut by the top edge
    expect(outsideScroller({ top: 300, bottom: 321 }, area)).toBe(false);
    expect(outsideScroller({ top: 30, bottom: 51 }, null)).toBe(false);
  });
});
