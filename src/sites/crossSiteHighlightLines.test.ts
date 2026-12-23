// v12 Task 15b fix 1 (review Important 1, the user's ruling that all three sites build the highlight,
// the quote and the multi-block <paragraph> alike). On claude.ai and ChatGPT a selection across blocks of
// an answer with nothing to clean (no chip, no formula, no code chrome) returned null, so the browser's own
// selection text was sent as the highlight and shown as the quote. Chrome puts an empty line after a block
// with a margin, which is how the Gemini app's "legs.\n\nc represents the" happened (item 3). Now, as on
// the Gemini app, such a selection is the reader's lines, one per block, the same text as its <paragraph>.
// Inside one block, and inside a question, nothing changes.
//
// Real fixtures: short-chat.html (claude.ai), chatgpt-conversation.html and chatgpt-citations.html.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { describe, expect, it, vi } from 'vitest';
import { testRange, textsUnder } from './testRange';
import type { SiteAdapter } from './types';
import { buildSections } from '../context/render';
import { makeFocal } from '../context/test-helpers';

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
async function use(s: 'claude' | 'chatgpt' | 'gemini-app'): Promise<Required<SiteAdapter>> {
  const a = (
    s === 'claude' ? (await import('./claude')).claudeAdapter : s === 'chatgpt' ? (await import('./chatgpt')).chatgptAdapter : (await import('./geminiApp')).geminiAppAdapter
  ) as Required<SiteAdapter>;
  site.adapter = a;
  return a;
}
const visible = (el: Element) => textsUnder(el).filter((t) => t.data.trim());
/** The end of `a`'s last text into the first `n` characters of `b`'s first text. */
function across(a: Element, b: Element, n = 5): Range {
  const end = visible(a).at(-1)!;
  const start = visible(b)[0]!;
  return testRange(end, Math.max(0, end.data.length - 12), start, Math.min(n, start.data.length));
}
const plain = (el: Element) => !el.querySelector('.katex, [data-pill], [data-citations], code, pre, a');

/** Two sibling blocks of `tag` in an answer, neither holding anything the cleaning would change. */
function siblings(doc: Document, answer: string, tag: string): [Element, Element] {
  for (const el of Array.from(doc.querySelectorAll(`${answer} ${tag}`))) {
    const next = el.nextElementSibling;
    if (next?.tagName === el.tagName && plain(el) && plain(next) && visible(el).length && visible(next).length && !el.querySelector('ul, ol')) return [el, next];
  }
  throw new Error(`no two plain sibling ${tag}s`);
}

function expectOneLinePerBlock(a: Required<SiteAdapter>, r: Range, first: Element, second: Element): void {
  const end = visible(first).at(-1)!;
  const start = visible(second)[0]!;
  const out = a.getFormulaHighlight(r);
  expect(out).not.toBeNull();
  expect(out).not.toMatch(/\n\s*\n/);
  const lines = out!.split('\n');
  expect(lines).toHaveLength(2);
  expect(lines[0]).toBe(end.data.slice(Math.max(0, end.data.length - 12)).replace(/\s+/g, ' ').trim());
  expect(lines[1]).toBe(start.data.slice(0, 5).replace(/\s+/g, ' ').trim());
  expect(a.getSelectionText(r)).toBe(out);
  expect(a.getParagraphAround(r)).toBe(out);
}

const CLAUDE_ANSWER = '[data-perf-reply-text]';
const CHATGPT_ANSWER = '[data-markdown-text-style="assistant-message"]';

describe('claude.ai: a highlight across blocks of an answer is one line per block (fix 1)', () => {
  it('short-chat.html, paragraph to paragraph', async () => {
    const doc = loadDom(read('short-chat.html'), '/chat/x');
    const a = await use('claude');
    const [p, q] = siblings(doc, CLAUDE_ANSWER, 'p');
    expectOneLinePerBlock(a, across(p, q), p, q);
  });

  it('short-chat.html, list item to list item', async () => {
    const doc = loadDom(read('short-chat.html'), '/chat/x');
    const a = await use('claude');
    const [li, next] = siblings(doc, CLAUDE_ANSWER, 'li');
    expectOneLinePerBlock(a, across(li, next), li, next);
  });

  it('inside one paragraph, and inside a question: unchanged (null, the browser text)', async () => {
    const doc = loadDom(read('short-chat.html'), '/chat/x');
    const a = await use('claude');
    const [p] = siblings(doc, CLAUDE_ANSWER, 'p');
    const t = visible(p)[0]!;
    expect(a.getFormulaHighlight(testRange(t, 0, t, Math.min(6, t.data.length)))).toBeNull();
    const question = doc.querySelector('[data-testid="user-message"]')!;
    const lines = visible(question);
    const r = testRange(lines[0]!, 0, lines.at(-1)!, lines.at(-1)!.data.length);
    expect(a.getFormulaHighlight(r)).toBeNull();
  });
});

describe('ChatGPT: a highlight across blocks of an answer is one line per block (fix 1)', () => {
  it.each(['chatgpt-conversation.html', 'chatgpt-citations.html'])('%s, paragraph to paragraph', async (name) => {
    const doc = loadDom(read(name), '/c/x');
    const a = await use('chatgpt');
    const [p, q] = siblings(doc, CHATGPT_ANSWER, 'p');
    expectOneLinePerBlock(a, across(p, q), p, q);
  });

  it('inside one paragraph, inside one code block, and inside a question: unchanged (null)', async () => {
    const doc = loadDom(
      '<div data-message-author-role="user"><div data-user-message-bubble><div>first line</div><div>second line</div></div></div>' +
        '<div data-markdown-text-style="assistant-message"><p>One plain paragraph here.</p><div data-code-block="true"><div data-markdown-copy="exclude"><div>Python</div></div>' +
        '<div class="cm-content"><div class="cm-line">def f(x):</div><div class="cm-line">    return x</div></div></div></div>',
      '/c/x',
    );
    const a = await use('chatgpt');
    const p = doc.querySelector('p')!.firstChild as Text;
    expect(a.getFormulaHighlight(testRange(p, 0, p, 8))).toBeNull();
    const lines = Array.from(doc.querySelectorAll('.cm-line')).map((l) => l.firstChild as Text);
    expect(a.getFormulaHighlight(testRange(lines[0]!, 0, lines[1]!, lines[1]!.data.length))).toBeNull();
    const q = Array.from(doc.querySelectorAll('[data-user-message-bubble] div')).map((l) => l.firstChild as Text);
    expect(a.getFormulaHighlight(testRange(q[0]!, 0, q[1]!, 6))).toBeNull();
  });
});

describe('all three sites: the same shape gives the same highlight, quote and <paragraph>', () => {
  it('a paragraph into a list item', async () => {
    const body = '<p>Intro words here.</p><ul><li>First item text</li><li>Second item</li></ul>';
    const outs: string[][] = [];
    const pages: [Parameters<typeof use>[0], string, string][] = [
      [
        'claude',
        `<div data-testid="transcript-row" data-index="0" data-perf-row="assistant"><div data-cds="Prose"><div data-perf-reply-text>${body}</div></div></div>`,
        '/chat/x',
      ],
      ['chatgpt', `<div data-markdown-text-style="assistant-message">${body}</div>`, '/c/x'],
    ];
    for (const [s, html, path] of pages) {
      const doc = loadDom(html, path);
      const a = await use(s);
      const p = doc.querySelector('p')!.firstChild as Text;
      const li = doc.querySelector('li')!.firstChild as Text;
      const r = testRange(p, 6, li, 5);
      outs.push([a.getFormulaHighlight(r) ?? '(null)', a.getSelectionText(r) ?? '(null)', a.getParagraphAround(r)]);
    }
    {
      // The Gemini app (2026-12): the real content capture's list, with an intro paragraph put before it.
      const doc = loadDom(read('gemini-app-2026-12-content.html'), '/app/094cb6d8f56722b5');
      const a = await use('gemini-app');
      const ul = doc.querySelector('section[data-test-id="model-response"] ul')!;
      const first = ul.querySelector('li')!;
      first.querySelector('p')!.innerHTML = '<span>First item text</span>';
      first.querySelector('ul')?.remove();
      const intro = doc.createElement('p');
      intro.textContent = 'Intro words here.';
      ul.closest('div')!.before(intro);
      const r = testRange(intro.firstChild!, 6, visible(first)[0]!, 5);
      outs.push([a.getFormulaHighlight(r) ?? '(null)', a.getSelectionText(r) ?? '(null)', a.getParagraphAround(r)]);
    }
    const expected = ['words here.\nFirst', 'words here.\nFirst', 'words here.\nFirst'];
    expect(outs).toEqual([expected, expected, expected]);
  });
});

describe('M-c still holds: a <paragraph> equal to the highlight is not sent twice', () => {
  it('on claude.ai and ChatGPT across blocks', async () => {
    for (const [s, name, path, answer] of [
      ['claude', 'short-chat.html', '/chat/x', CLAUDE_ANSWER],
      ['chatgpt', 'chatgpt-conversation.html', '/c/x', CHATGPT_ANSWER],
    ] as const) {
      const doc = loadDom(read(name), path);
      const a = await use(s);
      const [p, q] = siblings(doc, answer, 'p');
      const r = across(p, q);
      const highlight = a.getFormulaHighlight(r)!;
      expect(a.getParagraphAround(r)).toBe(highlight);
      const sections = buildSections(makeFocal({ highlight, paragraph: a.getParagraphAround(r) }), []).map((x) => x.name);
      expect(sections, s).not.toContain('paragraph');
    }
  });
});

// Task 15c fix 2 (live checks 4 and 9, the controller's ruling): a selection across cells of ONE table
// row is always the cleaned row, on all three sites, with or without a formula: cells joined with ' | ',
// whole formulas as TeX, partial formulas as their glyphs once, an empty middle cell keeping its slot. It
// reverses the "browser text" half of Task 15b fix 5 (7a40913), which only rows with a formula escaped
// (they went through the formula cleaner): the browser's text there has tabs between cells. A selection
// inside ONE cell stays the browser's own text (it is inside one block). The <paragraph> stays the whole
// row as indexed (fix 5's other half), so a selection of the whole row sends no repeated <paragraph> (M-c).
// Across two rows: one line per row (unchanged).
describe('one table row: the cleaned row on all three sites, the <paragraph> the whole row', () => {
  const cellText = (cell: Element) => visible(cell)[0]!;
  const cellsOf = (row: Element) => Array.from(row.children).filter((c) => /^(td|th)$/i.test(c.tagName));
  /** First cell to second cell of `row`. */
  function firstTwo(a: Required<SiteAdapter>, row: Element) {
    const [c0, c1] = cellsOf(row);
    const end = visible(c1!).at(-1)!;
    const r = testRange(cellText(c0!), 0, end, end.data.length);
    return { highlight: a.getFormulaHighlight(r), quote: a.getSelectionText(r), paragraph: a.getParagraphAround(r) };
  }
  /** The whole row, first character to last. */
  function wholeRow(row: Element): Range {
    const texts = visible(row);
    return testRange(texts[0]!, 0, texts.at(-1)!, texts.at(-1)!.data.length);
  }
  /** Inside the first cell only: the browser's text (null), and the <paragraph> still the whole row. */
  function expectInsideOneCell(a: Required<SiteAdapter>, row: Element, rowBlock: string) {
    const t = cellText(cellsOf(row)[0]!);
    const r = testRange(t, 0, t, Math.min(3, t.data.length));
    expect(a.getFormulaHighlight(r)).toBeNull();
    expect(a.getSelectionText(r)).toBeNull();
    expect(a.getParagraphAround(r)).toBe(rowBlock);
  }
  /** The whole row: highlight, quote and <paragraph> all the row as indexed, and no repeated <paragraph> section. */
  function expectWholeRow(a: Required<SiteAdapter>, row: Element, rowBlock: string) {
    const r = wholeRow(row);
    const highlight = a.getFormulaHighlight(r);
    expect(highlight).toBe(rowBlock);
    expect(a.getSelectionText(r)).toBe(rowBlock);
    expect(a.getParagraphAround(r)).toBe(rowBlock);
    const sections = buildSections(makeFocal({ highlight: highlight!, paragraph: a.getParagraphAround(r) }), []).map((x) => x.name);
    expect(sections).not.toContain('paragraph');
  }

  it('ChatGPT (chatgpt-conversation.html): one row without a formula is "a | b" (no tabs); two rows one line per row', async () => {
    const doc = loadDom(read('chatgpt-conversation.html'), '/c/x');
    const a = await use('chatgpt');
    const rows = Array.from(doc.querySelectorAll(`${CHATGPT_ANSWER} tr`));
    const rowBlock = '121 | 121 | ✅ Yes';
    expect(firstTwo(a, rows[1]!)).toEqual({ highlight: '121 | 121', quote: '121 | 121', paragraph: rowBlock });
    expectInsideOneCell(a, rows[1]!, rowBlock);
    expectWholeRow(a, rows[1]!, rowBlock);
    const header = Array.from(rows[0]!.children);
    const end = cellText(rows[1]!.children[1]!);
    const two = testRange(cellText(header[0]!), 0, end, end.data.length);
    expect(a.getFormulaHighlight(two)).toBe('Number | Reversed | Palindrome?\n121 | 121');
    expect(a.getParagraphAround(two)).toBe(a.getFormulaHighlight(two));
  });

  it('ChatGPT (chatgpt-code-math-table.html): a row with a formula has its TeX, once', async () => {
    const doc = loadDom(read('chatgpt-code-math-table.html'), '/c/6b17db6d-5608-83e8-b1ce-e12641164693');
    const a = await use('chatgpt');
    const row = Array.from(doc.querySelectorAll(`${CHATGPT_ANSWER} tr`)).find((r) => r.querySelector('.katex'))!;
    const rowBlock = a.getParagraphAround(testRange(cellText(cellsOf(row)[0]!), 0, cellText(cellsOf(row)[0]!), 1));
    expect(rowBlock).toMatch(/ \| \$[^$]+\$/);
    expectWholeRow(a, row, rowBlock);
    expect(firstTwo(a, row).highlight).not.toMatch(/\t/);
  });

  it('claude.ai (claude-table.html): without a formula, with one, inside one cell', async () => {
    const doc = loadDom(read('claude-table.html'), '/chat/x');
    const a = await use('claude');
    const header = doc.querySelector('thead tr')!;
    expect(firstTwo(a, header)).toEqual({ highlight: 'Name | Formula', quote: 'Name | Formula', paragraph: 'Name | Formula | Note' });
    expectInsideOneCell(a, header, 'Name | Formula | Note');
    expectWholeRow(a, header, 'Name | Formula | Note');
    const withMath = Array.from(doc.querySelectorAll('tbody tr')).find((r) => r.querySelector('.katex'))!;
    const rowBlock = a.getParagraphAround(wholeRow(withMath));
    expect(rowBlock).toMatch(/^[^|]+ \| \$[^$]+\$ \| /);
    expectWholeRow(a, withMath, rowBlock);
    expectInsideOneCell(a, withMath, rowBlock);
    // A part of the formula: its selected glyphs once (never its MathML or TeX copy), in the row's line.
    const [c0, c1] = cellsOf(withMath);
    const glyphs = visible(c1!.querySelector('.katex-html')!);
    const partial = testRange(cellText(c0!), 0, glyphs[1]!, glyphs[1]!.data.length);
    const name = visible(c0!).map((t) => t.data).join('').replace(/\s+/g, ' ').trim();
    expect(a.getFormulaHighlight(partial)).toBe(`${name} | ${glyphs[0]!.data}${glyphs[1]!.data}`.replace(/\s+/g, ' ').trim());
  });

  it('the Gemini app, 2026-12 layout (gemini-app-2026-12-content.html): without a formula, with one, inside one cell', async () => {
    const doc = loadDom(read('gemini-app-2026-12-content.html'), '/app/094cb6d8f56722b5');
    const a = await use('gemini-app');
    const row = doc.querySelector('section[data-test-id="model-response"] tbody tr')!;
    const rowBlock = 'Low gear | Small front, large rear | Steep climbs and starting from a stop';
    expect(firstTwo(a, row)).toEqual({ highlight: 'Low gear | Small front, large rear', quote: 'Low gear | Small front, large rear', paragraph: rowBlock });
    expectInsideOneCell(a, row, rowBlock);
    expectWholeRow(a, row, rowBlock);
    // A formula in a cell: the capture's own inline formula ($a$), put at the end of the second cell.
    const formula = doc.querySelector('section[data-test-id="model-response"] span[data-math]')!.cloneNode(true) as Element;
    cellsOf(row)[1]!.querySelector('p')!.append(' ', formula);
    const withMath = a.getParagraphAround(testRange(cellText(cellsOf(row)[0]!), 0, cellText(cellsOf(row)[0]!), 1));
    expect(withMath).toBe('Low gear | Small front, large rear $a$ | Steep climbs and starting from a stop');
    expectWholeRow(a, row, withMath);
  });

  it('the Gemini app, old layout (gemini-app-table.html): without a formula, inside one cell', async () => {
    const SCROLLER = (inner: string) => `<infinite-scroller data-test-id="chat-history-container" class="chat-history">${inner}</infinite-scroller>`;
    const html = read('gemini-app-table.html');
    const doc = loadDom(html.includes('<infinite-scroller') ? SCROLLER('') + html : SCROLLER('') + SCROLLER(html), '/app/8f586997a59a651d');
    const a = await use('gemini-app');
    const row = Array.from(doc.querySelectorAll('model-response tr')).find((r) => cellsOf(r).length >= 2 && cellsOf(r).every((c) => visible(c).length > 0))!;
    const rowBlock = a.getParagraphAround(testRange(cellText(cellsOf(row)[0]!), 0, cellText(cellsOf(row)[0]!), 1));
    expect(rowBlock).toMatch(/ \| /);
    const out = firstTwo(a, row);
    expect(out.highlight).toMatch(/^[^|\t]+ \| [^|\t]+$/);
    expect(out.quote).toBe(out.highlight);
    expect(out.paragraph).toBe(rowBlock);
    expectInsideOneCell(a, row, rowBlock);
    expectWholeRow(a, row, rowBlock);
  });
});
