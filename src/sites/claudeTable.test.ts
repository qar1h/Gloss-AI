// v12 Task 15b item 1: claude.ai tables (live check of c5412da). The reader took only `p, li, h1-h6,
// blockquote, pre` and display math as blocks, and a table's cells are none of them, so a whole table
// (the user's: Name | Formula | Note, inside `div.md-table-scroll`) was left out of the message, every
// nearby message and the chunk index: a well-formed prompt with the table silently missing (the live
// Gemini API answer even said "a markdown table that was supposed to be included"). Now a table is read
// as ChatGPT's and the Gemini app's readers read one: one `list-item` block per row, header first, cells
// joined with ' | ', formulas as TeX once, an empty cell keeping its slot.
//
// Fixture: claude-table.html (2026-12 layout, captured 2026-12-23, a throwaway chat). The old layout
// (short-chat.html) has no table of its own (its only "md-table-scroll" is inside a class string), so the
// captured table is put into one of its answers to show that layout reads it the same way.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { beforeAll, describe, expect, it } from 'vitest';
import { testRange, textsUnder } from './testRange';
import type { SiteAdapter } from './types';

let adapter: Required<SiteAdapter>;

function loadDom(bodyHtml: string, pathname = '/chat/table'): Document {
  const { document, window } = parseHTML(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = document;
  g.Node = (window as unknown as { Node: unknown }).Node;
  g.location = { pathname };
  return document as unknown as Document;
}

beforeAll(async () => {
  loadDom('<div></div>');
  adapter = (await import('./claude')).claudeAdapter as Required<SiteAdapter>;
});

const read = (name: string) => readFileSync(resolve(__dirname, '../../fixtures', name), 'utf8').replace(/\r\n/g, '\n');
const answerRow = (doc: Document) => doc.querySelector<HTMLElement>('[data-testid="transcript-row"][data-index="1"]')!;

const ROWS = [
  'Name | Formula | Note',
  'Pythagorean theorem | $a^2 + b^2 = c^2$ | Right triangles only',
  'Triangle area | $A = \\frac{1}{2}ab$ | Uses the two short sides',
  'Distance between points | $d = \\sqrt{(x_2 - x_1)^2 + (y_2 - y_1)^2}$ | Same rule on a graph',
];

describe('claude.ai reads a table: one list-item block per row, cells joined with " | " (item 1)', () => {
  it('the 2026-12 capture: four rows, header first, formulas once as TeX, between the list and the next paragraph', () => {
    const doc = loadDom(read('claude-table.html'));
    const blocks = adapter.getMessageBlocks(answerRow(doc));
    const rows = blocks.filter((b) => b.text.includes(' | '));
    expect(rows).toEqual(ROWS.map((text) => ({ type: 'list-item', text })));
    const first = blocks.findIndex((b) => b.text === ROWS[0]);
    expect(blocks[first - 1]!.text).toMatch(/^- /); // the list before it
    expect(blocks[first + 4]!.text).toMatch(/^Here is a small Python function/); // the paragraph after it
    const content = adapter.getMessageContent(answerRow(doc));
    for (const r of ROWS) expect(content).toContain(r);
    expect(content).not.toContain('a2+b2=c2'); // no MathML or glyph copy
    expect(adapter.getMessageText(answerRow(doc))).toContain('Right triangles only');
  });

  it('the old layout reads the same table the same way', () => {
    const doc = loadDom(read('short-chat.html'));
    const table = loadDom(read('claude-table.html')).querySelector('.md-table-scroll')!;
    const reply = doc.querySelectorAll('[data-perf-reply-text]');
    const target = reply[reply.length - 1]!;
    const row = target.closest<HTMLElement>('[data-testid="transcript-row"]')!;
    const before = adapter.getMessageBlocks(row);
    target.appendChild(table);
    const after = adapter.getMessageBlocks(row);
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after.slice(before.length)).toEqual(ROWS.map((text) => ({ type: 'list-item', text })));
  });

  it('an empty cell keeps its slot; an all-empty row is no block', () => {
    const doc = loadDom(read('claude-table.html'));
    const tr = answerRow(doc).querySelectorAll('tbody tr');
    tr[0]!.children[1]!.textContent = '';
    for (const cell of Array.from(tr[1]!.children)) cell.textContent = '';
    const rows = adapter.getMessageBlocks(answerRow(doc)).filter((b) => b.text.includes(' | '));
    expect(rows.map((b) => b.text)).toEqual([ROWS[0], 'Pythagorean theorem |  | Right triangles only', ROWS[3]]);
  });

  it('inline code in a cell is read as the cell text', () => {
    const doc = loadDom(read('claude-table.html'));
    const cell = answerRow(doc).querySelectorAll('tbody tr')[0]!.children[2]!;
    cell.innerHTML = 'Use <code>math.hypot(a, b)</code> here';
    expect(adapter.getMessageBlocks(answerRow(doc)).map((b) => b.text)).toContain('Pythagorean theorem | $a^2 + b^2 = c^2$ | Use math.hypot(a, b) here');
  });

  it('a highlight inside a cell: its <paragraph> is the row, as indexed; the highlight is the cell text', () => {
    const doc = loadDom(read('claude-table.html'));
    const cell = answerRow(doc).querySelectorAll('tbody tr')[0]!.children[2]!;
    const t = textsUnder(cell)[0]!;
    const range = testRange(t, 0, t, 5);
    expect(adapter.getParagraphAround(range)).toBe(ROWS[1]);
    expect(adapter.getFormulaHighlight(range)).toBeNull(); // the browser's own text ("Right")
  });

  // Fix 1 of the review (Minor 1). Neither layout below is in any capture: the real captured table is put
  // inside a list item, and a <p> into a cell, as getBlocks already supports both.
  it('a table inside a list item, a selection from the header into a row: one line per row, never the item', () => {
    const doc = loadDom(read('claude-table.html'));
    const li = answerRow(doc).querySelector('li')!;
    const itemText = adapter.getParagraphAround(testRange(textsUnder(li)[0]!, 0, textsUnder(li)[0]!, 1));
    const table = answerRow(doc).querySelector('.md-table-scroll')!;
    li.appendChild(table);
    expect(adapter.getMessageBlocks(answerRow(doc)).map((b) => b.text)).toEqual(expect.arrayContaining(ROWS));
    const head = textsUnder(table.querySelector('thead tr')!)[0]!;
    const cell = textsUnder(table.querySelectorAll('tbody tr')[0]!.children[0]!)[0]!;
    const range = testRange(head, 0, cell, cell.data.length);
    const expected = `${ROWS[0]}\nPythagorean theorem`;
    expect(adapter.getParagraphAround(range)).toBe(expected);
    expect(adapter.getFormulaHighlight(range)).toBe(expected);
    expect(adapter.getSelectionText(range)).toBe(expected);
    // Inside one cell of that table: the row, as indexed (not the list item, whose text leaves the table out).
    const one = testRange(cell, 0, cell, 4);
    expect(adapter.getParagraphAround(one)).toBe(ROWS[1]);
    expect(itemText).not.toContain('|');
  });

  it('a <p> inside a cell: the <paragraph> of a highlight there is its row, as indexed', () => {
    const doc = loadDom(read('claude-table.html'));
    const cell = answerRow(doc).querySelectorAll('tbody tr')[0]!.children[2]!;
    cell.innerHTML = '<p>Right triangles only</p>';
    expect(adapter.getMessageBlocks(answerRow(doc)).map((b) => b.text)).toContain(ROWS[1]);
    const t = textsUnder(cell)[0]!;
    expect(adapter.getParagraphAround(testRange(t, 0, t, 5))).toBe(ROWS[1]);
  });

  it('a selection across a whole row: highlight, quote and <paragraph> are the row as indexed', () => {
    const doc = loadDom(read('claude-table.html'));
    const tr = answerRow(doc).querySelectorAll('tbody tr')[0]!;
    const texts = textsUnder(tr);
    const glyphs = texts.filter((t) => !t.parentElement!.closest('.katex') || t.parentElement!.closest('.katex-html'));
    const range = testRange(texts[0]!, 0, glyphs.at(-1)!, glyphs.at(-1)!.data.length);
    expect(adapter.getFormulaHighlight(range)).toBe(ROWS[1]);
    expect(adapter.getSelectionText(range)).toBe(ROWS[1]);
    expect(adapter.getParagraphAround(range)).toBe(ROWS[1]);
  });

  // Final review Minor 1. No capture has a <br> or two <p> in a cell (Claude does write <br> in markdown
  // cells); they are put into one cell of the real capture. Before, textContent glued the words ("ab").
  describe('words in a cell are not glued at a <br> or between two <p> (final review Minor 1)', () => {
    const cases: Array<[string, string]> = [
      ['a <br>', 'Right triangles<br>only'],
      ['two <p>', '<p>Right triangles</p><p>only</p>'],
    ];
    for (const [name, html] of cases) {
      it(`${name} in a cell: the index and the <paragraph> of a one-row selection keep the words apart`, () => {
        const doc = loadDom(read('claude-table.html'));
        const cell = answerRow(doc).querySelectorAll('tbody tr')[0]!.children[2]!;
        cell.innerHTML = html;
        const row = 'Pythagorean theorem | $a^2 + b^2 = c^2$ | Right triangles only';
        expect(adapter.getMessageBlocks(answerRow(doc)).map((b) => b.text)).toContain(row);
        const t = textsUnder(cell)[0]!;
        expect(adapter.getParagraphAround(testRange(t, 0, t, 5))).toBe(row);
      });
    }

    it('a <br> in an ordinary paragraph is a space too', () => {
      const doc = loadDom(read('claude-table.html'));
      const p = answerRow(doc).querySelector('p')!;
      p.innerHTML = 'first line<br>second line';
      expect(adapter.getMessageBlocks(answerRow(doc)).map((b) => b.text)).toContain('first line second line');
    });
  });
});
