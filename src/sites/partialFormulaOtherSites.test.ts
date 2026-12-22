// v12 Task 15 (final review, I2, the other two sites): a selection across blocks that ends partway into a
// formula, with nothing else to clean (no chip, no whole formula). Its <paragraph> fell back to the Range's
// own text, which holds EVERY text node in it, the formula's hidden MathML and its TeX annotation too: the
// KaTeX triple (CLAUDE.md failure-mode item 8) through the selection path, on claude.ai and the Gemini app.
// A part of a formula is its selected glyphs, once, in the highlight, the quote and the paragraph.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { describe, expect, it, vi } from 'vitest';
import { testRange, textsUnder } from './testRange';
import type { SiteAdapter } from './types';

const site = vi.hoisted(() => ({ adapter: null as unknown }));
vi.mock('@/sites', () => ({ requireAdapter: () => site.adapter }));

function loadDom(bodyHtml: string, pathname: string): Document {
  const { document, window } = parseHTML(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = document;
  g.Node = (window as unknown as { Node: unknown }).Node;
  g.location = { pathname };
  return document as unknown as Document;
}
const read = (name: string) => readFileSync(resolve(__dirname, '../../fixtures', name), 'utf8').replace(/\r\n/g, '\n');
const mathmlOf = (k: Element) =>
  textsUnder(k.querySelector('.katex-mathml')!)
    .filter((n) => !n.parentElement!.closest('annotation'))
    .map((n) => n.data)
    .join('');

/** Neither the formula's TeX nor its MathML text, and its selected glyphs once. */
function once(out: string, k: Element, drawn: string): void {
  expect(out).not.toContain(k.querySelector('annotation')!.textContent!.trim());
  expect(out).not.toContain(mathmlOf(k));
  expect(out.split(drawn).length - 1).toBe(1);
}

async function useAdapter(module: string, name: string): Promise<Required<SiteAdapter>> {
  const adapter = ((await import(module)) as Record<string, unknown>)[name] as Required<SiteAdapter>;
  site.adapter = adapter;
  return adapter;
}

describe('claude.ai', () => {
  it('a drag from one paragraph into part of a formula in the next: the formula once, as glyphs', async () => {
    const doc = loadDom(read('claude-math.html'), '/chat/math');
    const adapter = await useAdapter('./claude', 'claudeAdapter');
    const focal = await import('../content/readFocal');
    // The answer's first paragraph starts with words and then an inline formula (a^2 + b^2 = c^2). A
    // paragraph of plain words is put before it, so the drag starts in another block with no formula between.
    const k = doc.querySelector('.standard-markdown > p .katex')!;
    const intro = doc.createElement('p');
    intro.textContent = 'Intro words.';
    k.closest('p')!.before(intro);
    const start = intro.firstChild as Text;
    const glyphs = textsUnder(k.querySelector('.katex-html')!);
    const end = glyphs[1]!;
    const range = testRange(start!, 0, end, end.data.length) as unknown as Range;
    const drawn = glyphs.slice(0, 2).map((n) => n.data).join('');
    once(adapter.getParagraphAround(range), k, drawn);
    const got = focal.readFocalAtClick(range, range.toString())!;
    once(got.raw.highlight, k, drawn);
    once(got.quote, k, drawn);
  });
});

describe('the Gemini app', () => {
  it('a drag from one paragraph into part of a formula in the next: the formula once, as glyphs', async () => {
    const formula = (() => {
      const d = loadDom(read('gemini-app-2026-12-content.html'), '/app');
      return Array.from(d.querySelectorAll('span[data-math]')).find((m) => m.getAttribute('data-math') === 'ax^2 + bx + c = 0')!.outerHTML;
    })();
    const CHAT = 'c39cfc4f2ee3e372';
    const jslog = `1;BardVeMetadataKey:${btoa(JSON.stringify([['r_aa01', `c_${CHAT}`]]))}`;
    const doc = loadDom(
      `<div data-chat-scrollport=""><article><section data-test-id="user-query"><div data-testid="user-prompt-bubble"><div data-testid="user-prompt-content"><p dir="ltr">q</p></div></div></section>` +
        `<section data-test-id="model-response" data-turn-status="settled" jslog="${jslog}"><div data-model-response-turn-id="r_aa01"><div>` +
        `<p><span>Intro words.</span></p><p><span>Roots of </span>${formula}<span> are known.</span></p>` +
        `</div></div></section></article></div>`,
      `/app/${CHAT}`,
    );
    const adapter = await useAdapter('./geminiApp', 'geminiAppAdapter');
    const focal = await import('../content/readFocal');
    const k = doc.querySelector('span[data-math] .katex')!;
    const intro = textsUnder(doc.querySelector('section[data-test-id="model-response"] p')!)[0]!;
    const glyphs = textsUnder(k.querySelector('.katex-html')!);
    const end = glyphs[1]!;
    const range = testRange(intro, 0, end, end.data.length) as unknown as Range;
    const drawn = glyphs.slice(0, 2).map((n) => n.data).join('');
    once(adapter.getParagraphAround(range), k, drawn);
    const got = focal.readFocalAtClick(range, range.toString())!;
    once(got.raw.highlight, k, drawn);
    once(got.quote, k, drawn);
  });
});
