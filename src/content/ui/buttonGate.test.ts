// Batch A fix, item 2 (live, ChatGPT): after a click on Explain with the words still selected, the
// Explain button came back while the popup was open. The gate decides every show of the button: the
// re-show rule (mouseup / keyup / dragend) never shows it while a popup is open or an Explain is in
// progress, and a selectionchange that reports the very selection being explained (a page that
// re-applies its selection, say) does not either. A different selection still may (to explain
// something else while a sticky popup stays open), and once the popup is closed (Escape) the same
// words come back on the next press-drag (V12-V13).

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { createButtonGate, type ButtonGate } from './buttonGate';
import { onSelectionReshow, type SelectionInfo } from './selection';

let document: Document;
let words: Node;
let other: Node;

beforeAll(() => {
  ({ document } = parseHTML('<!doctype html><html><body><p id="a">Selected words here</p><p id="b">Other text</p></body></html>') as unknown as {
    document: Document;
  });
  words = document.getElementById('a')!.firstChild!;
  other = document.getElementById('b')!.firstChild!;
});

interface FakeRange {
  startContainer: Node;
  startOffset: number;
  endContainer: Node;
  endOffset: number;
  getBoundingClientRect(): DOMRect;
}

const rectAt = (top: number): DOMRect => ({ top, bottom: top + 17, left: 10, right: 90, width: 80, height: 17 }) as DOMRect;
function range(node: Node, start: number, end: number, top = 100): FakeRange {
  return { startContainer: node, startOffset: start, endContainer: node, endOffset: end, getBoundingClientRect: () => rectAt(top) };
}
function info(r: FakeRange, text: string): SelectionInfo {
  return { text, range: r as unknown as Range, rect: r.getBoundingClientRect() };
}

const EXPLAINED = () => info(range(words, 0, 14), 'Selected words');

describe('createButtonGate', () => {
  let popupOpen: boolean;
  let gate: ButtonGate;

  beforeEach(() => {
    popupOpen = false;
    gate = createButtonGate(() => popupOpen);
  });

  it('with no popup and no Explain under way, both paths may show it', () => {
    expect(gate.mayReshow(EXPLAINED())).toBe(true);
    expect(gate.mayReshow(null)).toBe(true);
    expect(gate.mayShowOnChange(EXPLAINED())).toBe(true);
  });

  it('while an Explain is in progress (the click, before its popup is open) nothing shows it', () => {
    gate.beginExplain(EXPLAINED());
    expect(gate.mayReshow(EXPLAINED())).toBe(false);
    expect(gate.mayReshow(info(range(other, 0, 5), 'Other'))).toBe(false);
    expect(gate.mayShowOnChange(EXPLAINED())).toBe(false);
    expect(gate.mayShowOnChange(info(range(other, 0, 5), 'Other'))).toBe(false);
    gate.endExplain();
    expect(gate.mayReshow(EXPLAINED())).toBe(true); // no popup opened (an unreadable selection with no reason)
  });

  it('while the popup is open: no re-show of the words it explains, and a selectionchange of the same words does not show it', () => {
    gate.beginExplain(EXPLAINED());
    popupOpen = true;
    gate.endExplain();
    expect(gate.mayReshow(EXPLAINED())).toBe(false);
    expect(gate.mayReshow(info(range(words.parentNode!, 0, 1), 'Selected words'))).toBe(false); // same text, same place
    expect(gate.mayReshow(null)).toBe(false); // nothing selected: nothing to show
    expect(gate.mayShowOnChange(EXPLAINED())).toBe(false);
    // The same words as a fresh Range object, or with the same text and place (boundaries normalised).
    expect(gate.mayShowOnChange(info(range(words, 0, 14), 'Selected words'))).toBe(false);
    expect(gate.mayShowOnChange(info(range(words.parentNode!, 0, 1), 'Selected words'))).toBe(false);
  });

  it('a different selection while the popup is open may still show it (a sticky popup stays open)', () => {
    gate.beginExplain(EXPLAINED());
    popupOpen = true;
    gate.endExplain();
    expect(gate.mayShowOnChange(info(range(other, 0, 5, 300), 'Other'))).toBe(true);
    expect(gate.mayShowOnChange(info(range(words, 0, 8), 'Selected'))).toBe(true);
  });

  it('batch B item 1: a re-show of DIFFERENT words while the popup is open is allowed', () => {
    gate.beginExplain(EXPLAINED());
    popupOpen = true;
    gate.endExplain();
    expect(gate.mayReshow(info(range(other, 0, 5, 300), 'Other'))).toBe(true);
    expect(gate.mayReshow(info(range(words, 0, 8), 'Selected'))).toBe(true);
  });

  it('once the popup is closed, the same words may show it again', () => {
    gate.beginExplain(EXPLAINED());
    popupOpen = true;
    gate.endExplain();
    popupOpen = false;
    expect(gate.mayReshow(EXPLAINED())).toBe(true);
    expect(gate.mayShowOnChange(EXPLAINED())).toBe(true);
  });
});

// The gate with the real re-show listener, as index.ts wires it: the order of events a click on the
// Explain button makes (mouseup, then click, which opens the popup), then the page's later events.
describe('the re-show rule through the gate (item 2)', () => {
  let target: EventTarget;
  let shown: number;
  let popupOpen: boolean;
  let gate: ButtonGate;
  let stop: () => void;
  // What the page's selection is right now: the explained words by default, switchable per test.
  let current: { node: Node; range: FakeRange; text: string };
  const select = (node: Node, r: FakeRange, text: string): void => {
    current = { node, range: r, text };
  };

  beforeEach(() => {
    vi.useFakeTimers();
    target = new EventTarget();
    shown = 0;
    popupOpen = false;
    gate = createButtonGate(() => popupOpen);
    select(words, range(words, 0, 14), 'Selected words');
    (globalThis as unknown as { window: unknown }).window = {
      getSelection: () => ({
        isCollapsed: false,
        rangeCount: 1,
        anchorNode: current.node,
        focusNode: current.node,
        toString: () => current.text,
        getRangeAt: () => current.range,
      }),
    };
    stop = onSelectionReshow(() => void shown++, (now) => gate.mayReshow(now), () => [], target);
  });

  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  const send = (type: string, props: Record<string, unknown> = {}) => target.dispatchEvent(Object.assign(new Event(type), props));

  /** A click on Explain: its mouseup, then the click itself, which opens the popup synchronously. */
  function clickExplain(): void {
    send('mouseup');
    gate.beginExplain(EXPLAINED());
    popupOpen = true;
    gate.endExplain();
    vi.runAllTimers();
  }

  it("the Explain click's own mouse-up does not show it again", () => {
    clickExplain();
    expect(shown).toBe(0);
  });

  it('a mouse-up, key-up or drag end while the popup is open does not show it', () => {
    clickExplain();
    send('mouseup');
    send('keyup', { key: 'a' });
    send('dragend');
    vi.runAllTimers();
    expect(shown).toBe(0);
  });

  it('V12-V13: after Escape closes the popup, a press-drag in the same words brings it back; Escape alone does not', () => {
    clickExplain();
    popupOpen = false; // Escape closed it
    send('keyup', { key: 'Escape' });
    vi.runAllTimers();
    expect(shown).toBe(0);
    send('dragend'); // a press-drag inside the selection ends in dragend (or mouseup)
    vi.runAllTimers();
    expect(shown).toBe(1);
  });

  // Batch B step 0, item 1 (V12-Z1, live): a popup for OTHER words is open; the user selects new
  // words (the button shows), Escape hides it, and a press-drag inside the new selection did not
  // bring it back, because the re-show rule wanted "no popup open". Now only the popup's own words
  // block it.
  describe.each([
    ['mouseup', 'mouseup', {}],
    ['keyup', 'keyup', { key: 'a' }],
    ['dragend', 'dragend', {}],
  ] as const)('batch B item 1, on %s', (_name, type, props) => {
    it('the popup is open and the selection is its own words: no button', () => {
      clickExplain();
      send(type, { ...props });
      vi.runAllTimers();
      expect(shown).toBe(0);
    });

    it('the popup is open and the selection is DIFFERENT words: the button comes back', () => {
      clickExplain();
      select(other, range(other, 0, 5, 300), 'Other');
      send(type, { ...props });
      vi.runAllTimers();
      expect(shown).toBe(1);
    });

    it('no popup is open: unchanged (V12-V13), the button comes back', () => {
      send(type, { ...props });
      vi.runAllTimers();
      expect(shown).toBe(1);
    });
  });
});
