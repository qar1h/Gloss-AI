// v12 Task 10 (plan section 4, "Sending a message in the chat"; Task 8 review M5): the text anchor
// saved at the click, and the range built again from it when the site re-renders the message. Over a
// linkedom DOM, whose Range has no setStart/setEnd: `document.createRange` is a small stand-in here.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseHTML } from 'linkedom';
import type { SiteMessage } from '@/sites/types';
import { REANCHOR_RETRY_MS, anchorReader, rangeText, reanchor, saveTextAnchor, type TextAnchor } from './anchor';

let doc: Document;

/** A Range stand-in: the boundaries, `collapsed`, and a rect whose top is 100 + the start offset (so tests can tell ranges apart). */
interface FakeRange {
  startContainer: Node;
  startOffset: number;
  endContainer: Node;
  endOffset: number;
  commonAncestorContainer: Node;
  collapsed: boolean;
  setStart(node: Node, offset: number): void;
  setEnd(node: Node, offset: number): void;
  getBoundingClientRect(): DOMRect;
  getClientRects(): DOMRect[];
}

function commonAncestor(a: Node, b: Node): Node {
  for (let n: Node | null = a; n; n = n.parentNode) if (n.contains(b)) return n;
  return a.ownerDocument!.documentElement;
}

function fakeRange(start?: [Node, number], end?: [Node, number]): FakeRange {
  const r: FakeRange = {
    startContainer: doc.body,
    startOffset: 0,
    endContainer: doc.body,
    endOffset: 0,
    commonAncestorContainer: doc.body,
    collapsed: true,
    setStart(node, offset) {
      r.startContainer = node;
      r.startOffset = offset;
      update();
    },
    setEnd(node, offset) {
      r.endContainer = node;
      r.endOffset = offset;
      update();
    },
    getBoundingClientRect() {
      const top = 100 + r.startOffset;
      return { top, bottom: top + 20, left: 50, right: 90, width: 40, height: 20 } as DOMRect;
    },
    getClientRects() {
      return [r.getBoundingClientRect()];
    },
  };
  function update(): void {
    r.commonAncestorContainer = commonAncestor(r.startContainer, r.endContainer);
    r.collapsed = r.startContainer === r.endContainer && r.startOffset === r.endOffset;
  }
  if (start) r.setStart(...start);
  if (end) r.setEnd(...end);
  return r;
}

const asRange = (r: FakeRange): Range => r as unknown as Range;

beforeEach(() => {
  const { document } = parseHTML('<!doctype html><html><body></body></html>');
  doc = document as unknown as Document;
  (doc as unknown as { createRange: () => FakeRange }).createRange = () => fakeRange();
});

afterEach(() => {
  doc.body.replaceChildren();
});

/** A message element holding `html`, attached to the page. */
function message(id: string, html: string): SiteMessage {
  const element = doc.createElement('div');
  element.innerHTML = html;
  doc.body.append(element);
  return { id, role: 'assistant', element: element as unknown as HTMLElement };
}

const textNodes = (el: Node): Text[] => {
  const out: Text[] = [];
  const walker = el.ownerDocument!.createTreeWalker(el, 4);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text);
  return out;
};

/** The text a FakeRange built by reanchor covers. */
const covered = (range: Range | null, m: SiteMessage): string | null => (range ? rangeText(range, m.element) : null);

describe('saveTextAnchor', () => {
  it('the text and its offset come from the message element\'s text nodes', () => {
    const m = message('7', '<p>Light bends in <b>a process</b> called refraction.</p>');
    const [, bold] = textNodes(m.element); // "Light bends in ", "a process", " called refraction."
    const range = fakeRange([bold!, 2], [textNodes(m.element)[2]!, 7]);
    expect(saveTextAnchor(range, m)).toEqual({ messageId: '7', text: 'process called', offset: 'Light bends in a '.length });
  });

  it('a range that runs out of the message keeps only the part inside it', () => {
    const outside = doc.createElement('p');
    outside.textContent = 'before';
    doc.body.append(outside);
    const m = message('3', '<p>inside text</p>');
    const range = fakeRange([outside.firstChild!, 2], [textNodes(m.element)[0]!, 6]);
    expect(saveTextAnchor(range, m)).toEqual({ messageId: '3', text: 'inside', offset: 0 });
  });
});

describe('reanchor', () => {
  it('a re-rendered message gives a new range at the saved offset', () => {
    const m = message('10001', '<p>Light bends in a process called refraction.</p>');
    const saved = saveTextAnchor(fakeRange([textNodes(m.element)[0]!, 17], [textNodes(m.element)[0]!, 24]), m);
    expect(saved.text).toBe('process');
    // The site re-renders the answer: every node is new, the text the same (the Gemini app on send).
    m.element.innerHTML = '<p>Light bends in a <i>process</i> called refraction.</p>';
    const range = reanchor(saved, [m]);
    expect(covered(range, m)).toBe('process');
    expect(range!.startContainer).toBe(textNodes(m.element)[1]);
    expect(range!.startOffset).toBe(0);
  });

  it('the text moved, one occurrence: found there', () => {
    const m = message('4', '<p>Hello refraction world</p>');
    const saved = saveTextAnchor(fakeRange([textNodes(m.element)[0]!, 6], [textNodes(m.element)[0]!, 16]), m);
    m.element.innerHTML = '<p>Intro. Hello refraction world</p>';
    const range = reanchor(saved, [m]);
    expect(covered(range, m)).toBe('refraction');
    expect(range!.startOffset).toBe('Intro. Hello '.length);
  });

  it('two occurrences and the offset is wrong: off screen (null), never a guess', () => {
    const m = message('4', '<p>the cat sat</p>');
    const saved = saveTextAnchor(fakeRange([textNodes(m.element)[0]!, 4], [textNodes(m.element)[0]!, 7]), m);
    m.element.innerHTML = '<p>a cat sat, the cat ran</p>';
    expect(reanchor(saved, [m])).toBeNull();
    // At the saved offset it is found, even with another occurrence elsewhere.
    m.element.innerHTML = '<p>the cat sat, a cat ran</p>';
    expect(covered(reanchor(saved, [m]), m)).toBe('cat');
  });

  it('the message is gone (or its text is): off screen', () => {
    const m = message('4', '<p>refraction</p>');
    const saved: TextAnchor = { messageId: '4', text: 'refraction', offset: 0 };
    expect(reanchor(saved, [])).toBeNull();
    expect(reanchor({ ...saved, messageId: '5' }, [m])).toBeNull();
    m.element.innerHTML = '<p>reflection</p>';
    expect(reanchor(saved, [m])).toBeNull();
    expect(reanchor({ ...saved, text: '' }, [m])).toBeNull();
  });

  it('a formula in the message: the saved text comes from text nodes, so MathML does not break the match', () => {
    const html =
      '<p>The formula <span class="katex"><span class="katex-mathml"><math><semantics><mi>a</mi>' +
      '<annotation encoding="application/x-tex">a^2</annotation></semantics></math></span>' +
      '<span class="katex-html" aria-hidden="true">a2</span></span> holds here.</p>';
    const m = message('9', html);
    const nodes = textNodes(m.element); // "The formula ", "a", "a^2", "a2", " holds here."
    const saved = saveTextAnchor(fakeRange([nodes[0]!, 4], [nodes[4]!, 6]), m);
    expect(saved.text).toBe('formula aa^2a2 holds');
    m.element.innerHTML = html; // re-rendered
    const range = reanchor(saved, [m]);
    expect(covered(range, m)).toBe('formula aa^2a2 holds');
    expect(range!.startContainer).toBe(textNodes(m.element)[0]);
    expect(range!.endContainer).toBe(textNodes(m.element)[4]);
  });

  it('a span that ends exactly at a text node\'s end ends in that node', () => {
    const m = message('2', '<p>alpha<b>beta</b>gamma</p>');
    const saved = saveTextAnchor(fakeRange([textNodes(m.element)[0]!, 0], [textNodes(m.element)[1]!, 4]), m);
    expect(saved).toEqual({ messageId: '2', text: 'alphabeta', offset: 0 });
    m.element.innerHTML = '<p>alpha<b>beta</b>gamma</p>';
    const range = reanchor(saved, [m]);
    expect(range!.endContainer).toBe(textNodes(m.element)[1]);
    expect(range!.endOffset).toBe(4);
  });
});

describe('anchorReader: the range the popup follows', () => {
  it('a range that still holds the highlight is read as it is: the messages are never asked', () => {
    const m = message('1', '<p>Light bends in a process called refraction.</p>');
    const t = textNodes(m.element)[0]!;
    let asked = 0;
    const read = anchorReader(asRange(fakeRange([t, 17], [t, 24])), m, () => (asked++, [m]));
    expect(read()?.rect.top).toBe(117);
    expect(read()?.rect.top).toBe(117);
    expect(asked).toBe(0);
  });

  it('G2: the message rect is given for an answer only, on every read; a question never has one', () => {
    for (const role of ['assistant', 'user'] as const) {
      const m = { ...message('1', '<p>Light bends in a process called refraction.</p>'), role };
      (m.element as unknown as { getBoundingClientRect: () => DOMRect }).getBoundingClientRect = () =>
        ({ top: 0, bottom: 500, left: 300, right: 900, width: 600, height: 500 }) as DOMRect;
      const t = textNodes(m.element)[0]!;
      const read = anchorReader(asRange(fakeRange([t, 17], [t, 24])), m, () => [m]);
      const expected = role === 'assistant' ? { top: 0, bottom: 500, left: 300, right: 900 } : null;
      expect(read()?.message, role).toEqual(expected);
      expect(read({ force: true })?.message, role).toEqual(expected);
    }
  });

  it('a collapsed range is re-anchored once, and the new range is kept (once per re-render, not per frame)', () => {
    const m = message('1', '<p>Light bends in a process called refraction.</p>');
    const t = textNodes(m.element)[0]!;
    const range = fakeRange([t, 17], [t, 24]);
    let asked = 0;
    const read = anchorReader(asRange(range), m, () => (asked++, [m]));
    // The Gemini app re-renders the answer on send: the kept range collapses (P3 (c)).
    m.element.innerHTML = '<p>Intro. Light bends in a process called refraction.</p>';
    range.setStart(range.startContainer, 0);
    range.setEnd(range.startContainer, 0);
    expect(read()?.rect.top).toBe(100 + 24); // the new range, at the text's one occurrence
    expect(read()?.rect.top).toBe(124);
    expect(asked).toBe(1);
  });

  it('M5: a range that now describes a different span is re-anchored, never trusted', () => {
    const m = message('1', '<p>Light bends in a process called refraction.</p>');
    const t = textNodes(m.element)[0]!;
    let asked = 0;
    const read = anchorReader(asRange(fakeRange([t, 17], [t, 24])), m, () => (asked++, [m]));
    t.data = 'Light bends in a cat called refraction. A process.'; // partly re-rendered: same node, other text
    expect(read()?.rect.top).toBe(100 + 'Light bends in a cat called refraction. A '.length);
    expect(asked).toBe(1);
  });

  it('I1: the highlight can\'t be found again: null (off screen), retried at most once per REANCHOR_RETRY_MS, or when forced (a resize or zoom)', () => {
    expect(REANCHOR_RETRY_MS).toBe(250);
    const m = message('1', '<p>refraction</p>');
    const t = textNodes(m.element)[0]!;
    let asked = 0;
    let found: SiteMessage[] = [];
    let clock = 1000;
    const read = anchorReader(asRange(fakeRange([t, 0], [t, 10])), m, () => (asked++, found), () => clock);
    m.element.innerHTML = '<p>refraction</p>';
    expect(read()).toBeNull();
    expect(asked).toBe(1);
    // A burst of scroll frames: not asked again.
    for (const at of [1016, 1033, 1100, 1249]) {
      clock = at;
      expect(read()).toBeNull();
    }
    expect(asked).toBe(1);
    // A resize or zoom asks at once.
    expect(read({ force: true })).toBeNull();
    expect(asked).toBe(2);
    clock = 1249 + 249;
    expect(read()).toBeNull();
    expect(asked).toBe(2);
    clock = 1249 + 250;
    found = [m]; // back on the page
    expect(read()?.rect.top).toBe(100);
    expect(asked).toBe(3);
    // A success clears the throttle: the next re-render is re-anchored at once.
    m.element.innerHTML = '<p>refraction</p>';
    clock += 1;
    expect(read()?.rect.top).toBe(100);
    expect(asked).toBe(4);
  });

  it('M7: reading the messages throws: null (off screen), logged once per popup', () => {
    const m = message('1', '<p>refraction</p>');
    const t = textNodes(m.element)[0]!;
    let clock = 0;
    const read = anchorReader(
      asRange(fakeRange([t, 0], [t, 10])),
      m,
      () => {
        throw new Error('no adapter');
      },
      () => clock,
    );
    m.element.innerHTML = '<p>refraction</p>';
    const warn = console.warn;
    const warnings: unknown[] = [];
    console.warn = (...args: unknown[]) => void warnings.push(args[0]);
    try {
      expect(read()).toBeNull();
      clock = 1000;
      expect(read()).toBeNull();
      expect(read({ force: true })).toBeNull();
    } finally {
      console.warn = warn;
    }
    expect(warnings).toHaveLength(1);
    expect(String(warnings[0])).toMatch(/^\[gloss-ai\]/);
  });

  it('M3: the per-read check walks only the source message, never a wider common ancestor', () => {
    const before = doc.createElement('p');
    before.textContent = 'before';
    doc.body.append(before);
    const m = message('1', '<p>inside text</p>');
    for (let i = 0; i < 5; i++) {
      const other = doc.createElement('p');
      other.textContent = `other message ${i}`;
      doc.body.append(other);
    }
    // A range that starts outside the message: its common ancestor is the whole page.
    const range = fakeRange([before.firstChild!, 2], [textNodes(m.element)[0]!, 6]);
    expect(range.commonAncestorContainer).toBe(doc.body);
    const read = anchorReader(asRange(range), m, () => [m]);
    const roots: Node[] = [];
    const walk = doc.createTreeWalker.bind(doc);
    (doc as unknown as Record<string, unknown>).createTreeWalker = (root: Node, what?: number) => (roots.push(root), walk(root, what));
    try {
      expect(read()?.rect.top).toBe(102); // still holds: read as it is
    } finally {
      delete (doc as unknown as Record<string, unknown>).createTreeWalker;
    }
    expect(roots.length).toBeGreaterThan(0);
    for (const root of roots) expect(m.element.contains(root)).toBe(true);
  });

  it('M3: clipped to the message, a range that ends after it or starts after it reads only what is inside', () => {
    const m = message('1', '<p>inside text</p>');
    const after = doc.createElement('p');
    after.textContent = 'after';
    doc.body.append(after);
    expect(rangeText(fakeRange([textNodes(m.element)[0]!, 7], [after.firstChild!, 3]), m.element)).toBe('text');
    expect(rangeText(fakeRange([after.firstChild!, 1], [after.firstChild!, 3]), m.element)).toBe('');
  });

  it('without a message (a selection no message holds) the range alone is read', () => {
    const p = doc.createElement('p');
    p.textContent = 'outside';
    doc.body.append(p);
    const range = fakeRange([p.firstChild!, 1], [p.firstChild!, 4]);
    const read = anchorReader(asRange(range), null, () => {
      throw new Error('never asked');
    });
    expect(read()?.rect.top).toBe(101);
    range.setEnd(p.firstChild!, 1); // collapsed
    expect(read()).toBeNull();
  });
});
