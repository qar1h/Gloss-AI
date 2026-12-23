// v12 Task 15, follow-up P: the <paragraph> of a selection across blocks is built the same way on all
// three sites, as ChatGPT's has been since Batch C: one line per block (a table row one line, its cells
// joined with ' | '), code with its line breaks and indentation and without its chrome (language label,
// Copy), a whole formula as its TeX, a part of one as its glyphs once, and whatever the site's reader
// leaves out left out. claude.ai and the Gemini app used to flatten it to one line.
//
// P2: an empty table cell between two selected cells keeps its ' | ' slot, so the columns after it do not
// shift left ("A |  | C" stays three columns).
//
// Real fixtures for structure. Code text is set by hand where whitespace matters: a fixture is never
// trusted for the whitespace inside a line (CLAUDE.md).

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
async function use(site_: 'claude' | 'chatgpt' | 'gemini-app'): Promise<Required<SiteAdapter>> {
  const adapter = (
    site_ === 'claude'
      ? (await import('./claude')).claudeAdapter
      : site_ === 'chatgpt'
        ? (await import('./chatgpt')).chatgptAdapter
        : (await import('./geminiApp')).geminiAppAdapter
  ) as Required<SiteAdapter>;
  site.adapter = adapter;
  return adapter;
}
const between = (a: Text, b: Text) => testRange(a, 0, b, b.data.length) as unknown as Range;
const visible = (el: Element) => textsUnder(el).filter((t) => t.data.trim());
const CODE = 'def f(x):\n    return x';

/** A plain paragraph put just before `el`, so a drag can start in a block of its own. */
function introBefore(el: Element, text = 'Intro words.'): Text {
  const p = el.ownerDocument.createElement('p');
  p.textContent = text;
  el.before(p);
  return p.firstChild as Text;
}

describe('claude.ai: a multi-block <paragraph>', () => {
  it('a paragraph and a code block: two blocks as lines, the code indented, no language label or Copy', async () => {
    // (claude-code-message.html is a code block on its own, outside any message row: not an answer.)
    for (const fixture of ['claude-conversation-2026-12.html']) {
      const doc = loadDom(read(fixture), '/chat/p');
      const adapter = await use('claude');
      const pre = doc.querySelector('pre')!;
      (pre.querySelector('code') ?? pre).textContent = CODE;
      const wrapper = pre.parentElement!.parentElement!; // the code block: its chrome (label, Copy) and the <pre>
      expect(wrapper.textContent).toMatch(/python/);
      const intro = introBefore(wrapper);
      const range = between(intro, visible(pre).at(-1)!);
      expect(adapter.getParagraphAround(range), fixture).toBe(`Intro words.\n${CODE}`);
    }
  });

  it('a paragraph with an inline formula, a display formula and a list item: one line each, formulas as TeX once', async () => {
    const doc = loadDom(read('claude-math.html'), '/chat/p');
    const adapter = await use('claude');
    const p = doc.querySelector('.standard-markdown > p')!;
    const li = doc.querySelector('.standard-markdown ol > li')!;
    const range = between(visible(p)[0]!, visible(li).at(-1)!);
    const out = adapter.getParagraphAround(range);
    const lines = out.split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]!.split('$a^2 + b^2 = c^2$').length - 1).toBe(1);
    expect(lines[1]).toMatch(/^\$\$.+\$\$$/);
    expect(out).not.toContain('a2+b2'); // no MathML or glyph copy
    const message = adapter.getMessageContent(p.closest<HTMLElement>('[data-index]')!);
    for (const line of lines) expect(message).toContain(line);
  });

  it('across a list: one line per item, each the item as its own paragraph reads it', async () => {
    const doc = loadDom(read('claude-math.html'), '/chat/p');
    const adapter = await use('claude');
    const items = Array.from(doc.querySelectorAll('.standard-markdown ol > li'));
    expect(items.length).toBeGreaterThanOrEqual(2);
    const out = adapter.getParagraphAround(between(visible(items[0]!)[0]!, visible(items[1]!).at(-1)!));
    const one = (li: Element) => adapter.getParagraphAround(testRange(visible(li)[0]!, 0, visible(li)[0]!, 1) as unknown as Range);
    expect(out).toBe(`${one(items[0]!)}\n${one(items[1]!)}`);
  });

  it('a source chip inside the selection is left out', async () => {
    const doc = loadDom(read('claude-tool-use-2.html'), '/chat/p');
    const adapter = await use('claude');
    const chip = doc.querySelector('[data-citations]')!;
    const p = chip.closest('p')!;
    const next = p.nextElementSibling!;
    const out = adapter.getParagraphAround(between(visible(p).find((t) => !t.parentElement!.closest('[data-citations]'))!, visible(next).at(-1)!));
    expect(out).not.toContain(chip.textContent!.trim());
    expect(out.split('\n')).toHaveLength(2);
  });

  it('P2: a table row with an empty cell keeps three columns', async () => {
    const doc = loadDom(read('claude-math.html'), '/chat/p');
    const adapter = await use('claude');
    const p = doc.querySelector('.standard-markdown > p')!;
    const table = doc.createElement('table');
    table.innerHTML = '<tbody><tr><td>Name</td><td>Age</td><td>City</td></tr><tr><td>Bob</td><td></td><td>Paris</td></tr></tbody>';
    p.after(table);
    const intro = introBefore(table);
    const out = adapter.getParagraphAround(between(intro, visible(table).at(-1)!));
    expect(out).toBe('Intro words.\nName | Age | City\nBob | | Paris');
  });
});

describe('the Gemini app: a multi-block <paragraph>', () => {
  it('a paragraph and a code block: two blocks as lines, the code indented, no language label', async () => {
    const doc = loadDom(read('gemini-app-two-code-blocks.html'), '/app/abc');
    const adapter = await use('gemini-app');
    const pre = doc.querySelector('pre')!;
    pre.querySelector('code')!.textContent = CODE;
    const block = pre.closest('response-element') ?? pre.closest('code-block')!;
    expect(block.textContent).toContain('Python');
    const intro = introBefore(block);
    expect(adapter.getParagraphAround(between(intro, visible(pre).at(-1)!))).toBe(`Intro words.\n${CODE}`);
  });

  it('a paragraph with a whole formula and the next block: the formula once as TeX, one line per block', async () => {
    const doc = loadDom(read('gemini-app-2026-12-content.html'), '/app/abc');
    const adapter = await use('gemini-app');
    const math = Array.from(doc.querySelectorAll('span[data-math]')).find((m) => m.getAttribute('data-math') === 'ax^2 + bx + c = 0')!;
    const p = math.closest('p')!;
    const intro = introBefore(p);
    const out = adapter.getParagraphAround(between(intro, visible(p).at(-1)!));
    const lines = out.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe('Intro words.');
    expect(lines[1]!.split('$ax^2 + bx + c = 0$').length - 1).toBe(1);
    expect(out).not.toContain('ax2+bx'); // no MathML or glyph copy
  });

  it('two table rows: one line each, cells joined with " | "; P2: an empty cell keeps its slot', async () => {
    const doc = loadDom(read('gemini-app-table.html'), '/app/abc');
    const adapter = await use('gemini-app');
    const rows = Array.from(doc.querySelectorAll('table tr'));
    const cells = (r: Element) => Array.from(r.children).filter((c) => /^(td|th)$/i.test(c.tagName));
    expect(cells(rows[1]!).length).toBe(3);
    for (const span of Array.from(cells(rows[1]!)[1]!.querySelectorAll('span'))) span.textContent = ''; // empty the middle cell
    const out = adapter.getParagraphAround(between(visible(rows[0]!)[0]!, visible(rows[1]!).at(-1)!));
    const lines = out.split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]!.split(' | ')).toHaveLength(3);
    expect(lines[1]).toMatch(/^Independence \| \| \S/); // three columns, the middle one empty
  });

  it('ran code inside the selection is left out (an EXCLUSIONS entry)', async () => {
    const doc = loadDom(read('gemini-app-ran-code.html'), '/app/abc');
    const adapter = await use('gemini-app');
    const ran = doc.querySelector('.code-result-divider')!.closest('code-block')!;
    const answer = ran.closest('message-content')!;
    const texts = visible(answer);
    // The ran block opens the answer: a paragraph is put before it, and the drag ends in the text after it.
    const before = introBefore(ran.closest('response-element') ?? ran);
    const after = texts.slice(texts.indexOf(visible(ran).at(-1)!) + 1)[0]!;
    const out = adapter.getParagraphAround(between(before, after));
    expect(out).not.toContain('1000th prime');
    expect(out).not.toContain('Code output');
    // No line left over from the ran block's code: its seams were once kept as control characters (Task 15b item 2).
    expect(out).not.toMatch(new RegExp(`${String.fromCharCode(1)}|^\\s*$`, 'm'));
    expect(out.split('\n').length).toBeGreaterThanOrEqual(2);
  });
});

describe('ChatGPT, P2: an empty table cell keeps its slot', () => {
  it('in the highlight and the paragraph', async () => {
    const doc = loadDom(read('chatgpt-code-math-table.html'), '/c/6b17db6d-5608-83e8-b1ce-e12641164693');
    const adapter = await use('chatgpt');
    const row = Array.from(doc.querySelectorAll('[data-markdown-text-style="assistant-message"] tr')).find((r) => r.textContent!.includes('(1, -3, 2)'))!;
    Array.from(row.children)[1]!.querySelector('p')!.textContent = ''; // its formula cell, emptied
    const next = row.nextElementSibling!; // with a formula of its own, so the highlight is cleaned too
    const range = between(visible(row)[0]!, visible(next).at(-1)!);
    for (const out of [adapter.getFormulaHighlight(range) ?? '', adapter.getParagraphAround(range)]) {
      expect(out.split('\n')[0]).toBe('(1, -3, 2) | | 1, 2');
      expect(out.split('\n')[1]).toMatch(/\$.+\$/);
    }
  });
});

describe('all three sites: the same shape gives the same <paragraph>', () => {
  it('a paragraph then a code block', async () => {
    const outs: string[] = [];
    {
      const doc = loadDom(read('claude-conversation-2026-12.html'), '/chat/p');
      const adapter = await use('claude');
      const pre = doc.querySelector('pre')!;
      (pre.querySelector('code') ?? pre).textContent = CODE;
      outs.push(adapter.getParagraphAround(between(introBefore(pre.parentElement!.parentElement!), visible(pre).at(-1)!)));
    }
    {
      const doc = loadDom(read('gemini-app-two-code-blocks.html'), '/app/abc');
      const adapter = await use('gemini-app');
      const pre = doc.querySelector('pre')!;
      pre.querySelector('code')!.textContent = CODE;
      outs.push(adapter.getParagraphAround(between(introBefore(pre.closest('response-element') ?? pre.closest('code-block')!), visible(pre).at(-1)!)));
    }
    {
      const doc = loadDom(
        '<div data-markdown-text-style="assistant-message"><p>Intro words.</p><div data-code-block="true"><div data-markdown-copy="exclude"><div>Python</div><button>Copy</button></div>' +
          '<div class="cm-content"><div class="cm-line">def f(x):</div><div class="cm-line">    return x</div></div></div></div>',
        '/c/abc',
      );
      const adapter = await use('chatgpt');
      const a = doc.querySelector('[data-markdown-text-style]')!;
      outs.push(adapter.getParagraphAround(between(visible(a)[0]!, visible(a).at(-1)!)));
    }
    expect(outs).toEqual([`Intro words.\n${CODE}`, `Intro words.\n${CODE}`, `Intro words.\n${CODE}`]);
  });
});
