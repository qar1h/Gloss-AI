// v12 Task 15b item 3: on the Gemini app a selection across two list items gave the highlight and the
// popup quote "legs.\n\nc represents the" (live check of c5412da): a blank line between the items,
// where claude.ai gives one line per item. The 2026-12 layout puts a `<p>` inside every list item, and
// the browser's own selection text puts an empty line after a paragraph with a margin. When nothing was
// cleaned the adapter sent that text as it was. Now a selection across blocks of an answer is always the
// reader's text: one line per block (a list item, a paragraph, a row), the same text as its <paragraph>.
// A selection inside one block, with nothing to clean, still sends the browser's own text (unchanged).
//
// Real fixture for structure: gemini-app-2026-12-content.html (its list items each hold a `<p>`).

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { describe, expect, it, vi } from 'vitest';
import { testRange, textsUnder } from './testRange';
import type { SiteAdapter } from './types';

const site = vi.hoisted(() => ({ adapter: null as unknown }));
vi.mock('@/sites', () => ({ requireAdapter: () => site.adapter }));

function loadDom(bodyHtml: string): Document {
  const { document, window } = parseHTML(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = document;
  g.Node = (window as unknown as { Node: unknown }).Node;
  g.location = { pathname: '/app/abc' };
  return document as unknown as Document;
}
const read = (name: string) => readFileSync(resolve(__dirname, '../../fixtures', name), 'utf8').replace(/\r\n/g, '\n');
async function adapter(): Promise<Required<SiteAdapter>> {
  const a = (await import('./geminiApp')).geminiAppAdapter as Required<SiteAdapter>;
  site.adapter = a;
  return a;
}
const visible = (el: Element) => textsUnder(el).filter((t) => t.data.trim());
/** From `a` at offset `from` to `b` at offset `to` (the end of `b` when omitted). */
const range = (a: Text, from: number, b: Text, to = b.data.length) => testRange(a, from, b, to);

const ANSWER = 'section[data-test-id="model-response"]';

/** Two adjacent items of one list, neither holding a nested list, each holding a <p> (the 2026-12 shape). */
function twoItems(doc: Document): [Element, Element] {
  for (const li of Array.from(doc.querySelectorAll(`${ANSWER} li`))) {
    const next = li.nextElementSibling;
    if (next && !li.querySelector('ul, ol') && !next.querySelector('ul, ol') && li.querySelector('p') && next.querySelector('p')) return [li, next];
  }
  throw new Error('no two adjacent list items');
}

/** A block as it reads on its own (a one-character selection inside it). */
async function alone(el: Element): Promise<string> {
  const t = visible(el)[0]!;
  return (await adapter()).getParagraphAround(range(t, 0, t, 1));
}

describe('the Gemini app: a selection across blocks is one line per block (item 3)', () => {
  it('two list items: the highlight, the quote and the <paragraph> are one line per item, no blank line', async () => {
    const doc = loadDom(read('gemini-app-2026-12-content.html'));
    const g = await adapter();
    const [first, second] = twoItems(doc);
    const end = visible(first).at(-1)!;
    const start = visible(second)[0]!;
    const r = range(end, end.data.length - 6, start, 9);
    const expected = `${end.data.slice(-6).trim()}\n${start.data.slice(0, 9).trim()}`;
    expect(g.getFormulaHighlight(r)).toBe(expected);
    expect(g.getSelectionText(r)).toBe(expected);
    expect(g.getParagraphAround(r)).toBe(expected);
  });

  it('two whole items: one line each, as each item reads on its own', async () => {
    const doc = loadDom(read('gemini-app-2026-12-content.html'));
    const g = await adapter();
    const [a, b] = twoItems(doc);
    const pa = a.querySelector('p')!;
    const pb = b.querySelector('p')!;
    const r = range(visible(pa)[0]!, 0, visible(pb).at(-1)!);
    const out = g.getFormulaHighlight(r)!;
    expect(out).not.toMatch(/\n\s*\n/);
    expect(out.split('\n')).toHaveLength(2);
    expect(g.getSelectionText(r)).toBe(out);
  });

  it('heading to paragraph, and paragraph to list item: one line break per boundary, no blank line', async () => {
    const doc = loadDom(read('gemini-app-2026-12-content.html'));
    const g = await adapter();
    const h2 = doc.querySelector(`${ANSWER} h2`)!;
    const p = doc.querySelector(`${ANSWER} p`)!;
    const li = p.parentElement!.nextElementSibling!.querySelector('li')!;
    expect(li).not.toBeNull();
    const firstOfItem = li.querySelector('p')!;
    const r = range(visible(h2)[0]!, 0, visible(firstOfItem).at(-1)!);
    const out = g.getFormulaHighlight(r)!;
    expect(out).toBe([await alone(h2), await alone(p), await alone(firstOfItem)].join('\n'));
    expect(g.getSelectionText(r)).toBe(out);
    expect(g.getParagraphAround(r)).toBe(out);
  });

  it('inside one paragraph with nothing to clean: still the browser text (null), as before', async () => {
    const doc = loadDom(read('gemini-app-2026-12-content.html'));
    const g = await adapter();
    const [a] = twoItems(doc);
    const t = visible(a.querySelector('p')!)[0]!;
    const r = range(t, 0, t, Math.min(8, t.data.length));
    expect(g.getFormulaHighlight(r)).toBeNull();
    expect(g.getSelectionText(r)).toBeNull();
  });

  it('the old layout, two list items: one line per item too', async () => {
    for (const fixture of ['gemini-app-prose.html', 'gemini-app-code.html', 'gemini-app-sources.html', 'gemini-app-three-turns.html']) {
      const doc = loadDom(read(fixture));
      const g = await adapter();
      const list = Array.from(doc.querySelectorAll('model-response ul, model-response ol')).find((l) => l.querySelectorAll(':scope > li').length >= 2);
      if (!list) continue;
      const [a, b] = Array.from(list.querySelectorAll(':scope > li'));
      const r = range(visible(a!)[0]!, 0, visible(b!).at(-1)!);
      const out = g.getFormulaHighlight(r)!;
      expect(out, fixture).not.toMatch(/\n\s*\n/);
      expect(out.split('\n').length, fixture).toBeGreaterThanOrEqual(2);
      return;
    }
    throw new Error('no old-layout fixture with a list');
  });
});
