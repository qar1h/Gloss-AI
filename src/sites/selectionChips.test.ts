// v12 Task 12 (plan section 2, D5 A): each adapter's reader of the site's own selection chip, against
// the P2 captures (fixtures/*-chip*.html) and every other capture of that site. The chip may only move
// our Explain button; these tests pin that each reader finds exactly the chip and nothing else.
//
// linkedom has no layout: every element's rect is stubbed here, 10 × 10 by default, so an element a
// reader wrongly matched in another capture would have a size and be reported. The chip itself is
// found by the test another way (its text or its label) and given a rect of its own.

import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { beforeAll, describe, expect, it } from 'vitest';
import { placeExplainButton } from '../content/ui/buttonPlacement';
import type { SiteAdapter } from './types';

const FIXTURES = resolve(__dirname, '../../fixtures');
const read = (name: string) => readFileSync(resolve(FIXTURES, name), 'utf8');

/** Rects the stub gives, per element; anything else gets DEFAULT. */
let rects = new WeakMap<object, DOMRect>();
const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top }) as DOMRect;
const DEFAULT = rect(0, 0, 10, 10);

function load(bodyHtml: string): Document {
  const { document } = parseHTML(`<!doctype html><html><head></head><body>${bodyHtml}</body></html>`);
  // The prototype that defines getBoundingClientRect (linkedom's Element), stubbed once per document.
  let proto: Record<string, unknown> | null = Object.getPrototypeOf(document.body);
  while (proto && !Object.prototype.hasOwnProperty.call(proto, 'getBoundingClientRect')) proto = Object.getPrototypeOf(proto);
  proto!.getBoundingClientRect = function (this: object) {
    return rects.get(this) ?? DEFAULT;
  };
  rects = new WeakMap();
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = document;
  g.location = { pathname: '/', hostname: 'example.test', href: 'https://example.test/' };
  return document as unknown as Document;
}

let claude: SiteAdapter;
let chatgpt: SiteAdapter;
let gemini: SiteAdapter;

beforeAll(async () => {
  load('<div></div>');
  claude = (await import('./claude')).claudeAdapter;
  chatgpt = (await import('./chatgpt')).chatgptAdapter;
  gemini = (await import('./geminiApp')).geminiAppAdapter;
});

const chips = (adapter: SiteAdapter) => adapter.getSelectionChipRects!();

/** The element with this exact text, or the one carrying this aria-label: how the test finds the chip itself. */
function byLabel(doc: Document, tag: string, label: string): Element {
  const el = Array.from(doc.querySelectorAll(tag)).find((e) => e.getAttribute('aria-label') === label);
  expect(el, label).toBeDefined();
  return el!;
}

// The Gemini app's 2026-12 chip capture is the toolbar alone. Where it lives was recorded by the Task G
// probe (docs/superpowers/v12-gemini-capture-results.md, "where it lives"): a portal at the end of
// <body>, `div[id][data-base-ui-portal] > div[role=presentation][data-side][data-align][data-open] >
// div[role=toolbar]`. The test puts the capture back there.
const inPortal = (inner: string, side = 'bottom') =>
  `<div id="_r_cl_" data-base-ui-portal=""><div role="presentation" data-side="${side}" data-align="center" data-open="">${inner}</div></div>`;
const geminiChip2026 = () => read('gemini-app-chip-2026-12.html').replace(/^<!--[^\n]*-->\s*/, '');

describe('claude.ai: the Reply / Read aloud chip', () => {
  it('finds the chip (claude-chip.html)', () => {
    const doc = load(read('claude-chip.html'));
    const toolbar = byLabel(doc, '[role="toolbar"]', 'Selection actions');
    rects.set(toolbar, rect(570, 241, 204, 36));
    expect(chips(claude)).toEqual([rect(570, 241, 204, 36)]);
  });

  it('a zero-size chip is ignored', () => {
    const doc = load(read('claude-chip.html'));
    rects.set(byLabel(doc, '[role="toolbar"]', 'Selection actions'), rect(570, 241, 0, 0));
    expect(chips(claude)).toEqual([]);
  });

  const others = readdirSync(FIXTURES).filter(
    (f) => (f.startsWith('claude-') || f === 'short-chat.html' || f === 'long-chat-with-code.html') && f !== 'claude-chip.html',
  );
  it.each(others)('every existing fixture finds none: %s', (file) => {
    load(read(file));
    expect(chips(claude)).toEqual([]);
  });
});

describe('ChatGPT: the Ask ChatGPT / Comment chip', () => {
  it('finds the chip (chatgpt-chip.html)', () => {
    const doc = load(read('chatgpt-chip.html'));
    const button = Array.from(doc.querySelectorAll('button')).find((b) => b.textContent === 'Ask ChatGPT')!;
    rects.set(button.parentElement!, rect(401, 104, 170, 30));
    expect(chips(chatgpt)).toEqual([rect(401, 104, 170, 30)]);
  });

  it('a zero-size chip is ignored', () => {
    const doc = load(read('chatgpt-chip.html'));
    const button = Array.from(doc.querySelectorAll('button')).find((b) => b.textContent === 'Ask ChatGPT')!;
    rects.set(button.parentElement!, rect(401, 104, 0, 0));
    expect(chips(chatgpt)).toEqual([]);
  });

  const others = readdirSync(FIXTURES).filter((f) => f.startsWith('chatgpt-') && f !== 'chatgpt-chip.html');
  it.each(others)('every existing fixture finds none: %s', (file) => {
    load(read(file));
    expect(chips(chatgpt)).toEqual([]);
  });
});

describe('the Gemini app: the Ask Gemini chip, in both layouts', () => {
  it('the old layout: finds the chip (gemini-app-chip.html, highlight-to-ask-menu)', () => {
    const doc = load(read('gemini-app-chip.html'));
    rects.set(byLabel(doc, 'button', 'Ask Gemini about highlighted text'), rect(354, 228, 136, 48));
    expect(chips(gemini)).toEqual([rect(354, 228, 136, 48)]);
  });

  it('the 2026-12 layout: finds the chip (gemini-app-chip-2026-12.html, in its portal)', () => {
    const doc = load(`<main></main>${inPortal(geminiChip2026())}`);
    const toolbar = doc.querySelector('[data-base-ui-portal] [role="presentation"] > *')!;
    expect(toolbar.querySelector('button')).not.toBeNull();
    rects.set(toolbar, rect(380, 228, 132, 48));
    expect(chips(gemini)).toEqual([rect(380, 228, 132, 48)]);
  });

  it('the 2026-12 layout: above the selection (data-side="top") too; the side only moves our button', () => {
    const doc = load(`<main></main>${inPortal(geminiChip2026(), 'top')}`);
    rects.set(doc.querySelector('[data-base-ui-portal] [role="presentation"] > *')!, rect(380, 120, 132, 48));
    expect(chips(gemini)).toEqual([rect(380, 120, 132, 48)]);
  });

  it('a zero-size chip is ignored, in either layout', () => {
    let doc = load(read('gemini-app-chip.html'));
    rects.set(byLabel(doc, 'button', 'Ask Gemini about highlighted text'), rect(354, 228, 0, 0));
    expect(chips(gemini)).toEqual([]);
    doc = load(inPortal(geminiChip2026()));
    rects.set(doc.querySelector('[data-base-ui-portal] [role="presentation"] > *')!, rect(380, 228, 0, 0));
    expect(chips(gemini)).toEqual([]);
  });

  it('other portals are not the chip: a tooltip, a source popover, a toolbar outside a portal', () => {
    load(
      `<div data-base-ui-portal=""><div role="tooltip" data-side="top">A source title</div></div>` +
        `<div data-base-ui-portal=""><div role="presentation" data-side="bottom"><div role="dialog"><a href="#">A source</a></div></div></div>` +
        `<div data-base-ui-portal=""><div role="dialog" data-side="bottom"><div role="toolbar"><button>x</button></div></div></div>` +
        // The capture as saved, outside its portal: no message's action toolbar is ever taken for the chip.
        geminiChip2026(),
    );
    expect(chips(gemini)).toEqual([]);
  });

  const others = readdirSync(FIXTURES).filter(
    (f) => f.startsWith('gemini-app-') && f.endsWith('.html') && !f.startsWith('gemini-app-chip'),
  );
  it.each(others)('every existing fixture finds none: %s', (file) => {
    load(read(file));
    expect(chips(gemini)).toEqual([]);
  });
});

// Round P (live re-test, item 2): ChatGPT's chip arrives ~1 s after the selection, above it or below it, so the
// adapter says where it may come. The other two sites' chips show at once and are read as they are.
describe('predictSelectionChipRects (round P)', () => {
  const line = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });

  it('ChatGPT: a 170 × 30 chip, 38 px above the first line or mirrored under the last, from the selection start, 24 px wider on both sides', () => {
    const first = line(300, 200, 500, 220);
    const last = line(100, 240, 420, 260);
    expect(chatgpt.predictSelectionChipRects!({ firstLine: first, lastLine: last })).toEqual([
      line(276, 162, 494, 192),
      line(276, 269, 494, 299),
    ]);
  });

  it('claude.ai and the Gemini app do not predict: their chips are read when they show', () => {
    expect(claude.predictSelectionChipRects).toBeUndefined();
    expect(gemini.predictSelectionChipRects).toBeUndefined();
  });
});

// Fix round 3: the real chip's horizontal alignment is unmeasured, so a real chip a few px off the prediction must
// still count as the predicted one and leave the button where it was.
describe('ChatGPT late chip, placed through the real prediction (fix round 3)', () => {
  const viewport = { width: 1536, height: 639 };
  const button = { width: 90, height: 28 };
  const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });
  describe.each([18, 22, 24])('%i px line rects', (h) => {
    const mk = (top: number, left: number, right: number) => box(left, top, right, top + h);
    // The usual shape: the middle line is full width, so the row-end spot is pushed down.
    const lines = [mk(300, 400, 900), mk(300 + h, 300, 900), mk(300 + 2 * h, 300, 560)];
    const sel = { rect: box(300, 300, 900, 300 + 3 * h), lastLine: lines[2]!, lines };
    const place = (chips: ReturnType<typeof box>[], current?: { left: number; top: number }) =>
      placeExplainButton(sel, chips, viewport, button, null, undefined, undefined, {
        preferRow: true,
        predicted: chatgpt.predictSelectionChipRects!({ firstLine: lines[0]!, lastLine: lines[2]! }),
        current,
      });
    const realChip = (where: 'above' | 'below', dx: number) => {
      const top = where === 'above' ? lines[0]!.top - 38 : lines[2]!.bottom + 9;
      return box(400 + dx, top, 400 + dx + 170, top + 30);
    };

    it('with no chip the first spot is left of the last row, beside the words (the wider areas take the spot left of the first line)', () => {
      expect(place([])).toEqual({ left: 300 - 6 - button.width, top: lines[2]!.top + (h - button.height) / 2 });
    });
    for (const where of ['above', 'below'] as const) {
      for (const dx of [-20, -10, 0, 20]) {
        it(`a real chip ${where}, ${dx} px off: the button stays`, () => {
          const first = place([]);
          expect(place([realChip(where, dx)], first!)).toEqual(first);
        });
      }
    }
    it('a real chip that truly overlaps the button spot still moves it', () => {
      const f = place([])!;
      const chip = box(f.left - 5, f.top - 5, f.left + button.width + 5, f.top + button.height + 5);
      const moved = place([chip], f);
      expect(moved).not.toEqual(f);
    });
  });
});
