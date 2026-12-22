// v12 Task 15 (final review, I2): in the cleaned ChatGPT selection (the prompt's <highlight>, the
// cross-block <paragraph> and the popup quote) a formula that is only partly selected is its selected
// glyphs, once; never also its hidden MathML and TeX copies. That was the KaTeX triple (CLAUDE.md
// failure-mode item 8) coming back through the selection path: "D=b2−4acD=b^2-4acD=b".

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { beforeAll, describe, expect, it } from 'vitest';
import type { SiteAdapter } from './types';

let adapter: Required<SiteAdapter>;

function loadDom(bodyHtml: string, pathname = '/c/abc'): Document {
  const { document } = parseHTML(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = document;
  g.location = { pathname };
  return document as unknown as Document;
}

beforeAll(async () => {
  loadDom('<div></div>', '/');
  adapter = (await import('./chatgpt')).chatgptAdapter as Required<SiteAdapter>;
});

function textsOf(el: Node): Text[] {
  const out: Text[] = [];
  const walker = (el.ownerDocument ?? (el as Document)).createTreeWalker(el, 4);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n as Text).data.trim()) out.push(n as Text);
  return out;
}
const range = (a: Text, ao: number, b: Text, bo: number, common: Node, raw = 'RAW TEXT') =>
  ({ startContainer: a, startOffset: ao, endContainer: b, endOffset: bo, commonAncestorContainer: common, toString: () => raw }) as unknown as Range;

describe('I2: a partly selected formula is its glyphs, once', () => {
  const mathHtml = readFileSync(resolve(__dirname, '../../fixtures/chatgpt-code-math-table.html'), 'utf8');
  const chat = '/c/6b17db6d-5608-83e8-b1ce-e12641164693';
  const formulaWithTex = (doc: Document, tex: string) =>
    Array.from(doc.querySelectorAll('.katex')).find((k) => k.querySelector('annotation')?.textContent?.trim() === tex)!;
  const glyphTexts = (k: Element) => textsOf(k.querySelector('.katex-html')!);
  const answerOf = (k: Element) => k.closest('[data-markdown-text-style="assistant-message"]')!;
  /** The text of a formula's hidden MathML (without its TeX annotation): what a triple would add. */
  const mathmlOf = (k: Element) =>
    textsOf(k.querySelector('.katex-mathml')!)
      .filter((n) => !n.parentElement!.closest('annotation'))
      .map((n) => n.data)
      .join('');
  /** A partly selected formula: neither its TeX nor its MathML, and its selected glyphs once. */
  const noCopies = (out: string, k: Element, drawn: string) => {
    expect(out).not.toContain(k.querySelector('annotation')!.textContent!.trim());
    expect(out).not.toContain(mathmlOf(k));
    expect(out.split(drawn).length - 1).toBe(1);
  };

  it('a drag that ends partway into an inline formula (from the item before it)', () => {
    const doc = loadDom(mathHtml, chat);
    const k = formulaWithTex(doc, 'D=b^2-4ac');
    const li = k.closest('li')!;
    const prev = li.previousElementSibling!; // "c = constant": its formula is whole
    const g = glyphTexts(k);
    const end = g[2]!; // the third glyph run: "D", "=", "b"
    const r = range(textsOf(prev)[0]!, 0, end, end.data.length, answerOf(k));
    for (const out of [adapter.getFormulaHighlight(r)!, adapter.getParagraphAround(r)]) {
      noCopies(out, k, 'D=b');
      expect(out.endsWith('D=b')).toBe(true);
      expect(out).toContain('$c$');
    }
  });

  it('a drag that starts partway into an inline formula and ends partway into a later one', () => {
    const doc = loadDom(mathHtml, chat);
    const k = formulaWithTex(doc, 'D=b^2-4ac');
    const g = glyphTexts(k);
    const next = formulaWithTex(doc, 'x^2-3x+2=0'); // in the table after the list
    const ng = glyphTexts(next);
    const r = range(g[3]!, 0, ng[1]!, ng[1]!.data.length, answerOf(k));
    for (const out of [adapter.getFormulaHighlight(r)!, adapter.getParagraphAround(r)]) {
      noCopies(out, k, g.slice(3).map((n) => n.data).join(''));
      noCopies(out, next, ng.slice(0, 2).map((n) => n.data).join(''));
      expect(out).toContain('= discriminant');
    }
  });

  it('a drag that ends partway into a display formula', () => {
    const doc = loadDom(mathHtml, chat);
    const k = formulaWithTex(doc, 'ax^2+bx+c=0,\\quad a\\neq 0');
    const a = answerOf(k);
    const all = textsOf(a);
    const g = glyphTexts(k);
    // From the words just before the display formula (so its hidden copies are inside the selection).
    const startAt = all.slice(0, all.indexOf(g[0]!)).reverse().find((n) => !n.parentElement!.closest('.katex'))!;
    const r = range(startAt, 0, g[2]!, g[2]!.data.length, a);
    const highlight = adapter.getFormulaHighlight(r);
    expect(highlight).not.toBeNull(); // the hidden copies were dropped: the cleaned text is the highlight
    for (const out of [highlight!, adapter.getParagraphAround(r)]) noCopies(out, k, g.slice(0, 3).map((n) => n.data).join(''));
  });
});
