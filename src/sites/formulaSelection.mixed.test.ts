// v12 Task 13 (item 6): highlightWithFormulas, the selection's text with each WHOLE formula written once
// as its source. Hand-built DOM here (the site fixtures are exercised through each adapter's tests).

import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { highlightWithFormulas, type SelectionBoundaries } from './formulaSelection';

function dom(html: string): Document {
  return parseHTML(`<!doctype html><html><body>${html}</body></html>`).document as unknown as Document;
}
const formulaOf = (node: Node): Element | null => (node.nodeType === 1 ? (node as Element) : node.parentElement)?.closest('.f') ?? null;
const source = (f: Element): string => (f.hasAttribute('data-display') ? `$$${f.getAttribute('data-tex')}$$` : `$${f.getAttribute('data-tex')}$`);
const sel = (a: Node, ao: number, b: Node, bo: number, common: Node): SelectionBoundaries =>
  ({ startContainer: a, startOffset: ao, endContainer: b, endOffset: bo, commonAncestorContainer: common });
// A formula holds its TeX (hidden copy) and its glyphs, like KaTeX.
const F = (id: string, tex: string, glyphs: string[], display = false) =>
  `<span class="f" id="${id}" data-tex="${tex}"${display ? ' data-display=""' : ''}><span class="m">${tex}</span><span class="g">${glyphs.map((g) => `<i>${g}</i>`).join('')}</span></span>`;
const GLYPHS = '.g';
const run = (r: SelectionBoundaries) => highlightWithFormulas(r, formulaOf, source, { glyphs: GLYPHS });

const PAGE = `<p id="p">Roots of ${F('f', 'ax^2', ['a', 'x2'])} and ${F('g', 'D=1', ['D', '=1'])} are <b>real</b>.</p>`;

describe('highlightWithFormulas', () => {
  it('word + whole inline formula + word', () => {
    const d = dom(PAGE);
    const p = d.getElementById('p')!;
    expect(run(sel(p.firstChild!, 0, d.getElementById('f')!.nextSibling!, 4, p))).toBe('Roots of $ax^2$ and');
  });

  it('two whole formulas', () => {
    const d = dom(PAGE);
    const p = d.getElementById('p')!;
    const last = p.querySelector('b')!.firstChild!;
    expect(run(sel(p.firstChild!, 0, last, 4, p))).toBe('Roots of $ax^2$ and $D=1$ are real');
  });

  it('a whole display formula is $$…$$', () => {
    const d = dom(`<div id="r"><p id="p">See</p>${F('h', 'x=1', ['x', '=1'], true)}<p id="q">done</p></div>`);
    const r = d.getElementById('r')!;
    expect(run(sel(d.getElementById('p')!.firstChild!, 0, d.getElementById('q')!.firstChild!, 4, r))).toBe('See\n$$x=1$$\ndone');
  });

  it('a partly covered formula keeps its selected text raw; whole ones are replaced', () => {
    const d = dom(PAGE);
    const p = d.getElementById('p')!;
    const glyph = d.querySelector('#f i')!.firstChild!; // the formula's first glyph: the TeX copy before it is not selected
    const last = p.querySelector('b')!.firstChild!;
    const out = run(sel(d.querySelector('#f .g i:last-child')!.firstChild!, 0, last, 4, p));
    expect(out).toContain('x2');
    expect(out).not.toContain('$ax^2$');
    expect(out).toContain('$D=1$');
    void glyph;
  });

  it('a partly covered formula whose hidden copy is selected too: only its selected glyphs, once (Task 15, I2)', () => {
    const d = dom(PAGE);
    const p = d.getElementById('p')!;
    // From "Roots" (so the hidden TeX copy of f is inside the selection) to f's first glyph.
    const out = run(sel(p.firstChild!, 0, d.querySelector('#f .g i')!.firstChild!, 1, p));
    expect(out).toBe('Roots of a');
  });

  it('a formula with its glyphs selected from the first one is whole (the hidden copy before it is not required)', () => {
    const d = dom(PAGE);
    const p = d.getElementById('p')!;
    const first = d.querySelector('#f .g i')!.firstChild!;
    expect(run(sel(first, 0, d.getElementById('f')!.nextSibling!, 4, p))).toBe('$ax^2$ and');
  });

  it('no whole formula: null', () => {
    const d = dom(PAGE);
    const p = d.getElementById('p')!;
    expect(run(sel(p.firstChild!, 0, p.firstChild!, 5, p))).toBeNull();
  });

  it('a formula repeated by a selection is written once, whitespace runs collapse, style text is skipped', () => {
    const d = dom(`<p id="p">a \n\n  b <style>.x{}</style>${F('f', 'q', ['q'])}  c</p>`);
    const p = d.getElementById('p')!;
    expect(run(sel(p.firstChild!, 0, p.lastChild!, 3, p))).toBe('a b $q$ c');
  });

  it('left-out text (a citation) is dropped, and that alone makes the cleaned text the answer', () => {
    const d = dom(`<p id="p">One<em class="chip">SRC</em> two</p>`);
    const p = d.getElementById('p')!;
    const leave = { glyphs: GLYPHS, leaveOut: (n: Node) => n.parentElement?.closest('.chip') != null };
    expect(highlightWithFormulas(sel(p.firstChild!, 0, p.lastChild!, 4, p), formulaOf, source, leave)).toBe('One two');
    expect(highlightWithFormulas(sel(p.firstChild!, 0, p.firstChild!, 3, p), formulaOf, source, leave)).toBeNull();
  });
});
