// What is drawn on top of a point (v12 Task 12 fix round 5). The site's composer and header sit OVER the
// conversation's scroll box, so words under them are still inside every scroll band; the browser's own
// hit test (elementsFromPoint) says what is really on top. Pure decisions, tested with a fake lookup.

import { describe, expect, it } from 'vitest';
import { parseHTML } from 'linkedom';
import { boxCovered, createCoveredAt, lineCovered } from './coverage';

const { document } = parseHTML(`<!doctype html><html><body>
  <div id="scroller">
    <div id="chat"><p id="words">words</p></div>
    <div id="composer"><textarea id="box"></textarea></div>
  </div>
  <highlight-explainer-button id="ourButton"></highlight-explainer-button>
  <highlight-explainer-popup id="ourPopup"></highlight-explainer-popup>
</body></html>`);
const el = (id: string) => document.getElementById(id) as unknown as Element;
const chat = el('chat');
const viewport = { width: 1000, height: 600 };

/** A lookup that answers with the same stack at every point, topmost first. */
const stack =
  (...ids: string[]) =>
  () =>
    ids.map(el);

describe('a point is covered when something outside the conversation is on top of it', () => {
  it('the conversation itself on top: not covered', () => {
    const at = createCoveredAt({ container: chat, viewport, elementsAt: stack('words', 'chat', 'scroller') });
    expect(at(10, 10)).toBe(false);
  });

  it('the composer on top of the words: covered', () => {
    const at = createCoveredAt({ container: chat, viewport, elementsAt: stack('box', 'composer', 'scroller') });
    expect(at(10, 10)).toBe(true);
  });

  it("the container's own ancestors on top (the page background beside the chat column): not covered", () => {
    const at = createCoveredAt({ container: chat, viewport, elementsAt: stack('scroller') });
    expect(at(10, 10)).toBe(false);
    const root = createCoveredAt({ container: chat, viewport, elementsAt: () => [document.documentElement as unknown as Element] });
    expect(root(10, 10)).toBe(false);
  });

  it('our own button and popup hosts are skipped: the first element left decides', () => {
    const over = createCoveredAt({ container: chat, viewport, elementsAt: stack('ourButton', 'ourPopup', 'words', 'chat') });
    expect(over(1, 1)).toBe(false);
    const overComposer = createCoveredAt({ container: chat, viewport, elementsAt: stack('ourButton', 'box', 'composer') });
    expect(overComposer(1, 1)).toBe(true);
  });

  it('a host handed in as extra is skipped too', () => {
    const at = createCoveredAt({ container: chat, viewport, ownHosts: [el('composer')], elementsAt: stack('composer', 'words') });
    expect(at(1, 1)).toBe(false);
  });

  it('nothing found, no container, or a lookup that throws: not covered (today\'s behaviour)', () => {
    expect(createCoveredAt({ container: chat, viewport, elementsAt: () => [] })(1, 1)).toBe(false);
    expect(createCoveredAt({ container: chat, viewport, elementsAt: () => null })(1, 1)).toBe(false);
    expect(createCoveredAt({ container: null, viewport, elementsAt: stack('box') })(1, 1)).toBe(false);
    const throwing = createCoveredAt({
      container: chat,
      viewport,
      elementsAt: () => {
        throw new Error('no hit test here');
      },
    });
    expect(throwing(1, 1)).toBe(false);
  });

  it('points outside the window are never covered, and a repeated point is asked once', () => {
    let calls = 0;
    const at = createCoveredAt({
      container: chat,
      viewport,
      elementsAt: () => {
        calls++;
        return [el('box')];
      },
    });
    expect(at(-5, 10)).toBe(false);
    expect(at(10, 700)).toBe(false);
    expect(calls).toBe(0);
    expect(at(10, 10)).toBe(true);
    expect(at(10, 10)).toBe(true);
    expect(calls).toBe(1);
  });
});

describe('a line is hidden only when every sample point of it is covered', () => {
  const line = { left: 100, right: 300, top: 50, bottom: 70 };

  it('all three points covered: hidden', () => {
    expect(lineCovered(line, () => true, viewport)).toBe(true);
  });

  it('one point free (a header that stops short at one side): visible', () => {
    const seen: [number, number][] = [];
    const covered = (x: number, y: number) => {
      seen.push([x, y]);
      return x < 150;
    };
    expect(lineCovered(line, covered, viewport)).toBe(false);
    expect(seen.every(([, y]) => y === 60)).toBe(true); // mid-height
  });

  it('none covered: visible after one look (the middle)', () => {
    let calls = 0;
    expect(
      lineCovered(line, () => (calls++, false), viewport),
    ).toBe(false);
    expect(calls).toBe(1);
  });

  it('points are kept inside the window sideways', () => {
    const xs: number[] = [];
    lineCovered({ left: -40, right: 1400, top: 10, bottom: 30 }, (x) => (xs.push(x), true), viewport);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...xs)).toBeLessThanOrEqual(viewport.width - 1);
  });
});

describe('a spot is blocked when any sample point of its box is covered', () => {
  const box = { left: 100, top: 200, right: 192, bottom: 228 };

  it('the four corners (inset 1 px) and the centre are asked', () => {
    const seen = new Set<string>();
    boxCovered(box, (x, y) => (seen.add(`${x},${y}`), false));
    expect([...seen].sort()).toEqual(['101,201', '101,227', '146,214', '191,201', '191,227'].sort());
  });

  it('one covered corner is enough', () => {
    expect(boxCovered(box, (x, y) => x === 191 && y === 227)).toBe(true);
  });

  it('nothing covered: free', () => {
    expect(boxCovered(box, () => false)).toBe(false);
  });
});
