// Which formula, if any, a selection is "of". A browser's selection text of a rendered formula is
// the glyphs in layout order, e.g. "x= \n2a\n−b± \nb \n2\n −4ac" for the quadratic formula (seen
// live 2026-12-12). When all of the selected text lies in one formula, its source is sent instead.
// The boundaries are given as a browser Range gives them (linkedom's Range cannot set them).

import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { formulaSelected, type SelectionBoundaries } from './formulaSelection';

function dom(html: string): Document {
  return parseHTML(`<!doctype html><html><body>${html}</body></html>`).document as unknown as Document;
}
const formulaOf = (node: Node): Element | null =>
  (node.nodeType === 1 ? (node as Element) : node.parentElement)?.closest('.f') ?? null;
const sel = (startContainer: Node, startOffset: number, endContainer: Node, endOffset: number, common: Node): SelectionBoundaries =>
  ({ startContainer, startOffset, endContainer, endOffset, commonAncestorContainer: common });

// "Use <x = (-b ± √D) / 2a> here." with the formula as three glyph runs, like KaTeX's spans.
const PAGE = '<p id="p">Use <span class="f" id="f"><span>x=</span><span>−b±</span><span>2a</span></span> here, and <span class="f" id="g"><span>D</span></span>.</p>';

describe('formulaSelected', () => {
  it('is the formula when the selection starts and ends inside it, even across its glyph runs', () => {
    const d = dom(PAGE);
    const runs = Array.from(d.querySelectorAll('#f span')).map((s) => s.firstChild!);
    expect(formulaSelected(sel(runs[0]!, 1, runs[2]!, 1, d.getElementById('f')!), formulaOf)).toBe(d.getElementById('f'));
  });

  it('is the formula when the selection lies inside one glyph run', () => {
    const d = dom(PAGE);
    const run = d.querySelector('#f span')!.firstChild!;
    expect(formulaSelected(sel(run, 0, run, 2, run), formulaOf)).toBe(d.getElementById('f'));
  });

  it('is the formula when the selection covers it exactly, with only spaces around it', () => {
    const d = dom(PAGE);
    const p = d.getElementById('p')!;
    const before = p.firstChild!; // "Use "
    const after = d.getElementById('f')!.nextSibling!; // " here, and "
    expect(formulaSelected(sel(before, 3, after, 1, p), formulaOf)).toBe(d.getElementById('f'));
    // ...and given as element boundaries (the formula's index in its parent), as a triple-click or a
    // drag that ends between nodes reports them.
    const i = Array.from(p.childNodes).indexOf(d.getElementById('f')!);
    expect(formulaSelected(sel(p, i, p, i + 1, p), formulaOf)).toBe(d.getElementById('f'));
  });

  it('is null when any word outside the formula is selected too', () => {
    const d = dom(PAGE);
    const p = d.getElementById('p')!;
    const after = d.getElementById('f')!.nextSibling!;
    expect(formulaSelected(sel(p.firstChild!, 0, after, 0, p), formulaOf)).toBeNull(); // "Use " + formula
    expect(formulaSelected(sel(p.firstChild!, 3, after, 5, p), formulaOf)).toBeNull(); // formula + "here"
  });

  it('is null when the selection spans two formulas', () => {
    const d = dom(PAGE);
    const p = d.getElementById('p')!;
    const f = d.querySelector('#f span')!.firstChild!;
    const g = d.querySelector('#g span')!.firstChild!;
    expect(formulaSelected(sel(f, 0, g, 1, p), formulaOf)).toBeNull();
  });

  it('is null for plain text', () => {
    const d = dom(PAGE);
    const t = d.getElementById('p')!.firstChild!;
    expect(formulaSelected(sel(t, 0, t, 3, t), formulaOf)).toBeNull();
  });

  it('is null for a stand-in without boundaries (only a real Range has them), never a crash', () => {
    const d = dom(PAGE);
    expect(formulaSelected({ commonAncestorContainer: d.getElementById('p')! } as unknown as SelectionBoundaries, formulaOf)).toBeNull();
  });
});
