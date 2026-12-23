// v12 Task 15 (final review, I1): the cleaned ChatGPT selection (the prompt's <highlight>, the
// cross-block <paragraph> and the popup quote) has the lines the reader would write.
//  - I1: inline `code` in a sentence is part of the sentence, not a code block of its own (it used to put
//    every inline code span on a line of its own), and a table row is one line, its cells joined with
//    ' | ' as the reader writes a row (it used to put every cell on a line of its own).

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
const span = (first: Text, last: Text, common: Node, raw?: string) => range(first, 0, last, last.data.length, common, raw);

// A citation pill in its real shape (chatgpt-citations.html): the pill is a <div> inside a popover trigger.
const PILL =
  '<span data-d-component="popover-trigger" role="button"><span data-d-component="box"><div data-pill="" data-d-component="badge"><span>SRCNAME+1</span></div></span></span>';
// An inline KaTeX formula in ChatGPT's shape: the math wrapper, MathML with its TeX annotation, then the glyphs.
const INLINE_X2 =
  '<span data-d-component="math"><span class="katex"><span class="katex-mathml"><math><semantics><mrow><msup><mi>x</mi><mn>2</mn></msup></mrow>' +
  '<annotation encoding="application/x-tex">x^2</annotation></semantics></math></span><span class="katex-html" aria-hidden="true"><span class="mord">x</span><span class="mord">2</span></span></span></span>';
const ANSWER = (inner: string) => `<div data-markdown-text-style="assistant-message">${inner}</div>`;

describe('I1: inline code stays in its sentence', () => {
  it('a paragraph with inline code and a pill: one line, in the highlight, the quote and the paragraph', () => {
    const doc = loadDom(ANSWER(`<p>Call <code>foo()</code> to start ${PILL} now.</p>`));
    const p = doc.querySelector('p')!;
    const t = textsOf(p);
    const r = span(t[0]!, t.at(-1)!, p);
    expect(adapter.getFormulaHighlight(r)).toBe('Call foo() to start now.');
    expect(adapter.getSelectionText(r)).toBe('Call foo() to start now.');
    expect(adapter.getParagraphAround(r)).toBe('Call foo() to start now.');
  });

  it('a pill in the middle of a sentence (its real <div> shape) does not break the line', () => {
    const doc = loadDom(ANSWER(`<p>Before ${PILL} after.</p>`));
    const p = doc.querySelector('p')!;
    const t = textsOf(p);
    expect(adapter.getFormulaHighlight(span(t[0]!, t.at(-1)!, p))).toBe('Before after.');
  });

  it('a paragraph with inline code and a whole formula: one line, the formula as TeX', () => {
    const doc = loadDom(ANSWER(`<p>Square <code>x</code> to get ${INLINE_X2} here.</p>`));
    const p = doc.querySelector('p')!;
    const t = textsOf(p).filter((n) => !n.parentElement!.closest('.katex-mathml'));
    const r = span(t[0]!, t.at(-1)!, p);
    expect(adapter.getFormulaHighlight(r)).toBe('Square x to get $x^2$ here.');
    expect(adapter.getSelectionText(r)).toBe('Square x to get $x^2$ here.');
    expect(adapter.getParagraphAround(r)).toBe('Square x to get $x^2$ here.');
  });

  it('across two paragraphs with inline code: one line per paragraph, in the highlight and the paragraph', () => {
    const doc = loadDom(ANSWER(`<p>Call <code>foo()</code> to start ${PILL} now.</p><p>Then <code>bar()</code> stops it.</p>`));
    const a = doc.querySelector('[data-markdown-text-style]')!;
    const t = textsOf(a);
    const r = span(t[0]!, t.at(-1)!, a);
    const want = 'Call foo() to start now.\nThen bar() stops it.';
    expect(adapter.getFormulaHighlight(r)).toBe(want);
    expect(adapter.getParagraphAround(r)).toBe(want);
  });

  it('plain paragraphs with inline code (nothing to clean): the forced paragraph still keeps each sentence whole', () => {
    const doc = loadDom(ANSWER('<p>Call <code>foo()</code> to start now.</p><p>Next</p>'));
    const a = doc.querySelector('[data-markdown-text-style]')!;
    const t = textsOf(a);
    expect(adapter.getParagraphAround(span(t[0]!, t.at(-1)!, a))).toBe('Call foo() to start now.\nNext');
  });

  it('code blocks still keep their lines, blank lines and indentation (CodeMirror, <pre>, bare <code>)', () => {
    const doc = loadDom(
      ANSWER(
        '<p>Intro with <code>inline</code> code</p>' +
          '<div data-code-block="true"><div data-markdown-copy="exclude"><div>Python</div><button>Copy</button></div>' +
          '<div class="cm-content"><div class="cm-line">def f(x):</div><div class="cm-line">    if x:</div><div class="cm-line"><br></div><div class="cm-line">        return 1</div></div></div>' +
          '<div data-code-block="true"><pre>for i in a:\n    g(i)</pre></div>' +
          '<div data-code-block="true"><div data-code-block-source=""><code>while 1:\n    h()</code></div></div>' +
          '<p>Done</p>',
      ),
    );
    const a = doc.querySelector('[data-markdown-text-style]')!;
    const t = textsOf(a);
    const r = span(t[0]!, t.at(-1)!, a);
    const want = 'Intro with inline code\ndef f(x):\n    if x:\n\n        return 1\nfor i in a:\n    g(i)\nwhile 1:\n    h()\nDone';
    expect(adapter.getFormulaHighlight(r)).toBe(want);
    expect(adapter.getParagraphAround(r)).toBe(want);
  });
});

describe('I1: a table selection keeps its rows', () => {
  const mathHtml = readFileSync(resolve(__dirname, '../../fixtures/chatgpt-code-math-table.html'), 'utf8');
  const chat = '/c/6b17db6d-5608-83e8-b1ce-e12641164693';

  it('the whole table: one line per row, cells joined with " | ", formulas as TeX, the same rows as the message', () => {
    const doc = loadDom(mathHtml, chat);
    const table = doc.querySelector('[data-markdown-text-style="assistant-message"] table')!;
    const t = textsOf(table).filter((n) => !n.parentElement!.closest('.katex-mathml'));
    const r = span(t[0]!, t.at(-1)!, table);
    const message = adapter.getMessageContent(table.closest<HTMLElement>('[data-markdown-text-style="assistant-message"]')!);
    for (const out of [adapter.getFormulaHighlight(r)!, adapter.getParagraphAround(r)]) {
      const lines = out.split('\n');
      expect(lines).toHaveLength(table.querySelectorAll('tr').length);
      expect(lines[0]).toBe('a, b, c | Equation | Roots');
      expect(lines[1]).toBe('(1, -3, 2) | $x^2-3x+2=0$ | 1, 2');
      for (const line of lines) expect(message).toContain(line);
    }
  });

  it('a list inside a cell is indexed as blocks of its own (visitNested), so a selection in its item has that item as its <paragraph>, not the row (Task 15c fix round 1, Minor 5)', () => {
    // Hand-built: no ChatGPT capture has a list in a table cell.
    const doc = loadDom(ANSWER('<table><tbody><tr><td><p>Cell words</p></td><td><ul><li>Item in a cell</li></ul></td></tr></tbody></table>'));
    const message = adapter.getMessageContent(doc.querySelector<HTMLElement>('[data-markdown-text-style]')!);
    expect(message.split('\n\n')).toContain('- Item in a cell'); // its own block
    const item = textsOf(doc.querySelector('li')!)[0]!;
    expect(adapter.getParagraphAround(range(item, 0, item, 4, item, 'Item'))).toBe('Item in a cell');
    // A cell's <p> is still part of its row's block.
    const cell = textsOf(doc.querySelector('td p')!)[0]!;
    expect(adapter.getParagraphAround(range(cell, 0, cell, 4, cell, 'Cell'))).toMatch(/^Cell words \| /);
  });

  it('a selection inside one cell keeps the browser text; its <paragraph> is the whole row, as indexed (Task 15c fix 2)', () => {
    const doc = loadDom(mathHtml, chat);
    const cell = Array.from(doc.querySelectorAll('td')).find((c) => c.textContent === '(1, -3, 2)')!;
    const t = textsOf(cell)[0]!;
    const r = range(t, 0, t, 5, t, '(1, -');
    expect(adapter.getFormulaHighlight(r)).toBeNull(); // nothing to clean: the browser's text is right
    // The cell's <p> is part of its row's one block (visitTable), as on claude.ai and the Gemini app.
    expect(adapter.getParagraphAround(r)).toBe('(1, -3, 2) | $x^2-3x+2=0$ | 1, 2');
  });
});
