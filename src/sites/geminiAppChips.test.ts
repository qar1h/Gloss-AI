// v12 Task G3 (live check G6): a citation chip's site name must not reach the prompt by any path. The
// chip is `span[data-hide-from-message-actions] > button`. Its wrapper `[data-stream-block]` is there only
// right after streaming: a reload drops every data-stream-* attribute, so every check here runs on BOTH
// captures of the same answer, the streamed one and the reloaded one. And a highlight's text comes from
// the browser's selection, not from the reader, so it needs its own cleaning on either page.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { reanchor, saveTextAnchor } from '../content/ui/anchor';
import { testRange, textsUnder } from './testRange';
import type { SiteAdapter } from './types';

const site = vi.hoisted(() => ({ adapter: null as unknown }));
vi.mock('@/sites', () => ({ requireAdapter: () => site.adapter }));

let adapter: Required<SiteAdapter>;
let focal: typeof import('../content/readFocal');

function loadDom(bodyHtml: string, pathname: string): Document {
  const { document } = parseHTML(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = document;
  g.location = { pathname };
  return document as unknown as Document;
}

beforeAll(async () => {
  loadDom('<div></div>', '/app');
  adapter = (await import('./geminiApp')).geminiAppAdapter as Required<SiteAdapter>;
  site.adapter = adapter;
  focal = await import('../content/readFocal');
});

const ANSWER = 'section[data-test-id="model-response"]';
const collapse = (t: string) => t.replace(/\s+/g, ' ').trim();
const read = (name: string) => readFileSync(resolve(__dirname, '../../fixtures', name), 'utf8');
const REASON = /around the answer/;

/** The chips by what a person sees in the capture: the marked span holding a button. No stream attribute. */
const chipsIn = (root: ParentNode) =>
  Array.from(root.querySelectorAll('[data-hide-from-message-actions]')).filter((el) => el.firstElementChild?.tagName === 'BUTTON');

describe.each([
  ['streamed', 'gemini-app-2026-12-sources.html', 9],
  ['reloaded', 'gemini-app-2026-12-sources-reloaded.html', 0],
])('the sources answer, %s', (_name, file, wrappers) => {
  function open() {
    const doc = loadDom(read(file), '/app/c39cfc4f2ee3e372');
    const message = adapter.getAllMessages().find((m) => m.role === 'assistant')!;
    const chips = chipsIn(message.element);
    expect(chips).toHaveLength(9);
    expect(doc.querySelectorAll('[data-stream-block="inline_citations"]')).toHaveLength(wrappers);
    return { doc, message, chips };
  }
  /** The last text before a chip and the first text after it in its answer. */
  function around(answer: Element, chip: Element) {
    const texts = textsUnder(answer);
    const inChip = textsUnder(chip);
    const before = texts[texts.indexOf(inChip[0]!) - 1]!;
    const after = texts.slice(texts.indexOf(inChip[inChip.length - 1]!) + 1).find((t) => !t.parentElement!.closest('[data-hide-from-message-actions], [data-testid="chat-response-action-bar"]'))!;
    return { before, after, inChip };
  }

  it('the chat is recognised, and the message holds no chip name but every link', () => {
    const { message, chips } = open();
    const content = adapter.getMessageContent(message.element);
    for (const chip of chips) {
      const cited = collapse(chip.closest('p')!.textContent!).slice(0, -collapse(chip.textContent!).length).trim();
      expect(content).toContain(cited);
      expect(content).not.toMatch(new RegExp(`${cited.slice(-12).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*${collapse(chip.textContent!).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
      expect(adapter.getMessageForNode(textsUnder(chip)[0]!)).toBeNull();
      expect(adapter.explainBlockedReason(textsUnder(chip)[0]!)).toMatch(REASON);
    }
    for (const link of Array.from(message.element.querySelectorAll('a[data-test-id="inline-prose-link"]'))) {
      expect(content).toContain(collapse(link.textContent!));
    }
  });

  it('a highlight across a chip: every path leaves the name out, the words on both sides stay', () => {
    const { message, chips } = open();
    let across = 0;
    for (const chip of chips) {
      const { before, after, inChip } = around(message.element, chip);
      const from = Math.max(0, before.data.trimEnd().length - 12);
      const range = testRange(before, from, after, Math.min(8, after.data.length));
      const raw = range.toString().trim();
      expect(raw).toContain(inChip[0]!.data); // what the browser gives
      const got = focal.readFocalAtClick(range, raw)!;
      for (const t of inChip) if (t.data.trim().length > 3) expect(got.raw.highlight).not.toContain(t.data.trim());
      expect(got.raw.highlight.startsWith(before.data.slice(from).trim())).toBe(true);
      expect(got.raw.highlight.endsWith(after.data.slice(0, 8).trim())).toBe(true);
      expect(got.raw.highlight.split('\n').length).toBe(2); // a chip ends its paragraph here: two blocks, two lines
      expect(collapse(got.raw.paragraph)).not.toContain(`${collapse(before.data.slice(from))}${collapse(chip.textContent!)}`);
      expect(got.quote).toBe(got.raw.highlight);
      across++;
    }
    expect(across).toBe(9);
  });

  it('a highlight that only runs into a chip, or starts inside one, is the words outside it', () => {
    const { message, chips } = open();
    const { before, after, inChip } = around(message.element, chips[0]!);
    const words = before.data.trimEnd().slice(-12);
    const ends = testRange(before, before.data.trimEnd().length - 12, inChip[0]!, 3);
    const endsRead = focal.readFocalAtClick(ends, ends.toString().trim())!;
    expect(endsRead.raw.highlight).toBe(words.trim());
    expect(endsRead.raw.paragraph).toContain(words.trim());

    const starts = testRange(inChip[0]!, 2, after, after.data.length);
    const startsRead = focal.readFocalAtClick(starts, starts.toString().trim())!;
    expect(startsRead, 'starting in a chip must not refuse the words after it').not.toBeNull();
    expect(startsRead.message.id).toBe(message.id);
    expect(startsRead.raw.highlight).toBe(collapse(after.data));
    expect(starts.startContainer).toBe(inChip[0]!); // the page's own range is never changed
  });

  it('several chips in one highlight: none of their names, nothing else lost', () => {
    const { message, chips } = open();
    const first = around(message.element, chips[0]!).before;
    const last = around(message.element, chips[8]!).before;
    const range = testRange(first, 0, last, last.data.length);
    const { raw, quote } = focal.readFocalAtClick(range, range.toString().trim())!;
    // Built on its own: the answer's text between the two points with the chips taken out.
    const texts = textsUnder(message.element);
    const kept = texts
      .slice(texts.indexOf(first), texts.indexOf(last) + 1)
      .filter((t) => !t.parentElement!.closest('[data-hide-from-message-actions], [data-testid="chat-response-action-bar"]'))
      .map((t) => t.data)
      .join('');
    const squeeze = (t: string) => t.replace(/\s+|\|/g, '');
    expect(squeeze(raw.highlight)).toBe(squeeze(kept));
    expect(quote).toBe(raw.highlight);
    // No paragraph of its own (it spans many): the same cleaned text, never the browser's.
    expect(collapse(raw.paragraph)).toBe(collapse(raw.highlight));
  });

  it('a chip alone gets the reason, from inside it or from its outer edges', () => {
    const { message, chips } = open();
    const { before, inChip } = around(message.element, chips[0]!);
    const lastText = inChip[inChip.length - 1]!;
    const chip = chips[0]!;
    const inside = testRange(inChip[0]!, 0, lastText, lastText.data.length);
    const fromText = testRange(before, before.data.length, lastText, lastText.data.length);
    const parent = chip.parentElement!;
    const at = Array.from(parent.childNodes).indexOf(chip);
    const byElement = testRange(parent, at, parent, at + 1);
    for (const range of [inside, fromText, byElement]) {
      expect(focal.readFocalAtClick(range, range.toString().trim())).toBeNull();
      expect(focal.whyNotExplainable(range)).toMatch(REASON);
    }
  });

  it('a highlight that touches no chip is untouched: the browser\'s own text, the same range', () => {
    const { message, chips } = open();
    const { before } = around(message.element, chips[0]!);
    const range = testRange(before, 0, before, 10);
    expect(adapter.getFormulaHighlight(range)).toBeNull();
    expect(adapter.getSelectionText(range)).toBeNull();
    expect(adapter.adjustSelection(range)).toBe(range);
    expect(focal.readFocalAtClick(range, 'as the browser gave it')).toMatchObject({ quote: 'as the browser gave it', raw: { highlight: 'as the browser gave it' } });
  });

  it('the popup still finds a highlight that spans a chip again by its text (anchor.ts)', () => {
    const { doc, message, chips } = open();
    const { before, after } = around(message.element, chips[0]!);
    const range = testRange(before, 2, after, 5);
    const saved = saveTextAnchor(range, message);
    (doc as unknown as { createRange: () => unknown }).createRange = () => testRange(doc.body, 0, doc.body, 0);
    const again = reanchor(saved, [message])!;
    expect(again).not.toBeNull();
    expect([again.startContainer, again.startOffset, again.endContainer, again.endOffset]).toEqual([before, 2, after, 5]);
  });
});

// Shapes the captures do not hold (a chip with a sentence after it, in a list item, a table cell, beside
// math), copied from the captures' own chip, both as streamed and as reloaded.
describe.each([
  ['streamed', (c: string) => `<span data-stream-block="inline_citations">${c}</span>`],
  ['reloaded', (c: string) => c],
])('hand-built answers with the captured chip, %s', (_name, wrap) => {
  const chip = (name: string) =>
    wrap(`<span data-hide-from-message-actions=""><button type="button" aria-expanded="false" aria-label="ARIA ${name}" tabindex="0" data-base-ui-click-trigger=""><span><span dir="ltr"><span>${name}</span></span></span></button></span>`);
  const CHAT = 'c0ffee0000000009';
  function open(body: string) {
    const jslog = `1;BardVeMetadataKey:${btoa(JSON.stringify([['r_aa01', `c_${CHAT}`]]))}`;
    const doc = loadDom(
      `<div data-chat-scrollport=""><article><section data-test-id="user-query"><div data-testid="user-prompt-bubble"><div data-testid="user-prompt-content"><p dir="ltr">q</p></div></div></section>` +
        `<section data-test-id="model-response" data-turn-status="settled" jslog="${jslog}"><div data-model-response-turn-id="r_aa01"><div>${body}</div></div></section></article></div>`,
      `/app/${CHAT}`,
    );
    return { doc, answer: doc.querySelector(ANSWER)! };
  }
  const node = (root: Element, needle: string) => textsUnder(root).find((t) => t.data.includes(needle))!;
  const content = (answer: Element) => adapter.getMessageContent(answer as HTMLElement);
  const select = (a: Text, from: string, b: Text, to: string) => testRange(a, a.data.indexOf(from), b, b.data.indexOf(to) + to.length);
  const click = (range: Range) => focal.readFocalAtClick(range, range.toString().trim())!;

  it('no word glued and none lost around a chip in mid-paragraph', () => {
    const { answer } = open(`<p><span>Sales rise ahead of 2027:</span>${chip('SITENAME')}<span>The next model is cheaper</span>${chip('OTHERSITE')}<span>, they say.</span></p>`);
    expect(content(answer)).toBe('Sales rise ahead of 2027: The next model is cheaper, they say.');
    const got = click(select(node(answer, 'Sales'), 'ahead', node(answer, 'they say'), 'they say.'));
    expect(got.raw.highlight).toBe('ahead of 2027: The next model is cheaper, they say.');
    expect(got.raw.paragraph).toBe(content(answer));
  });

  it('in a list item directly, in its paragraph, and in a table cell', () => {
    const { answer } = open(
      `<ol start="3"><li><div data-hide-from-message-actions=""><span>3.</span></div><span>Direct item</span>${chip('SITEA')}</li>` +
        `<li><div data-hide-from-message-actions=""><span>4.</span></div><div><p><span>Wrapped item</span>${chip('SITEB')}</p></div></li></ol>` +
        `<table><tbody><tr><td><p><span>Cell one</span>${chip('SITEC')}</p></td><td><p><span>Cell two</span></p></td></tr></tbody></table>`,
    );
    expect(content(answer)).toBe('3. Direct item\n\n4. Wrapped item\n\nCell one | Cell two');
    const got = click(select(node(answer, 'Direct'), 'Direct', node(answer, 'Cell two'), 'two'));
    expect(got.raw.highlight).toBe('Direct item\n4. Wrapped item\nCell one | Cell two');
    expect(got.raw.highlight).not.toMatch(/SITE|ARIA/);
  });

  it('with a formula in the same highlight: the formula once, as its source; a part of one as its glyphs only', () => {
    const doc0 = loadDom(read('gemini-app-2026-12-content.html'), '/app');
    const formula = Array.from(doc0.querySelectorAll('span[data-math]')).find((m) => m.getAttribute('data-math') === 'ax^2 + bx + c = 0')!.outerHTML;
    const { answer } = open(`<p><span>Roots of </span>${formula}<span> are known.</span>${chip('SITENAME')}<span>Next sentence.</span></p>`);
    const whole = click(select(node(answer, 'Roots'), 'Roots', node(answer, 'Next'), 'Next'));
    expect(whole.raw.highlight).toBe('Roots of $ax^2 + bx + c = 0$ are known. Next');
    expect(whole.raw.paragraph).toBe('Roots of $ax^2 + bx + c = 0$ are known. Next sentence.');

    const glyphs = textsUnder(answer.querySelector('[data-math] [aria-hidden="true"]')!);
    const last = glyphs[glyphs.length - 1]!;
    const part = click(testRange(last, 0, node(answer, 'Next'), 4));
    expect(part.raw.highlight).toBe(`${last.data.trim()} are known. Next`);
    expect(part.raw.highlight).not.toContain('ax^2');

    // The formula and the chip and nothing else: the formula.
    const { answer: only } = open(`<p><span>Roots of </span>${formula}${chip('SITENAME')}<span>Next sentence.</span></p>`);
    const g = textsUnder(only.querySelector('[data-math] [aria-hidden="true"]')!);
    const c = node(only, 'SITENAME');
    expect(click(testRange(g[0]!, 0, c, c.data.length)).raw.highlight).toBe('$ax^2 + bx + c = 0$');
  });

  // G3 fix round 1 (I2): once a chip is in the selection its text is ours, not the browser's, so every
  // break the browser drew between two words has to be there too, as the reader writes it.
  it('a chip and several <br>s: no words glued, and the same words as the paragraph and the message', () => {
    const { answer } = open(`<p><span>one two</span>${chip('SITENAME')}<br><span>three</span> four<br>five<br><br>six <br> seven<br>, eight</p>`);
    expect(content(answer)).toBe('one two three four five six seven, eight');
    const got = click(select(node(answer, 'one'), 'one', node(answer, 'eight'), 'eight'));
    expect(got.raw.highlight).toBe('one two three four five six seven, eight');
    expect(got.raw.paragraph).toBe(got.raw.highlight);
    expect(got.quote).toBe(got.raw.highlight);
  });

  it('a <br> beside a formula, whole or partly selected, and inside code', () => {
    const doc0 = loadDom(read('gemini-app-2026-12-content.html'), '/app');
    const formula = Array.from(doc0.querySelectorAll('span[data-math]')).find((m) => m.getAttribute('data-math') === 'ax^2 + bx + c = 0')!.outerHTML;
    const { answer } = open(`<p><span>Words.</span>${chip('SITENAME')}<span>Take</span><br>${formula}<br><span>and go</span></p>`);
    expect(content(answer)).toBe('Words. Take $ax^2 + bx + c = 0$ and go');
    expect(click(select(node(answer, 'Words'), 'Words', node(answer, 'and go'), 'go')).raw.highlight).toBe(content(answer));
    const glyph = textsUnder(answer.querySelector('[data-math] [aria-hidden="true"]')!)[0]!;
    expect(click(testRange(node(answer, 'Words'), 0, glyph, 1)).raw.highlight).toBe(`Words. Take ${glyph.data[0]}`);

    const { answer: code } = open(`<p><span>See.</span>${chip('SITENAME')}</p><pre><code>a = 1<br>    b = 2</code></pre>`);
    expect(click(select(node(code, 'See'), 'See', node(code, 'b = 2'), '2')).raw.highlight).toBe('See.\na = 1\n    b = 2');
  });

  it('every block boundary separates words: paragraphs, list items, cells, paragraphs inside an item or a cell', () => {
    const { answer } = open(
      `<h2>Title</h2><p>First</p><p>Second${chip('SITENAME')}</p><ul><li>item a</li><li><p>item b</p><p>more b</p></li><li>item c<ul><li>inner c</li></ul></li></ul>` +
        `<table><tbody><tr><td>c1</td><td><p>c2</p><p>more c2</p></td><td>c3<br>more c3</td></tr><tr><td>d1</td><td>d2</td><td>d3</td></tr></tbody></table>` +
        `<blockquote><p>quote a</p><p>quote b</p></blockquote>`,
    );
    const got = click(select(node(answer, 'Title'), 'Title', node(answer, 'quote b'), 'quote b'));
    expect(got.raw.highlight.split('\n')).toEqual([
      'Title', 'First', 'Second', 'item a', 'item b more b', 'item c', 'inner c', 'c1 | c2 more c2 | c3 more c3', 'd1 | d2 | d3', 'quote a', 'quote b',
    ]);
    const words = (t: string) => t.replace(/[-|]/g, ' ').split(/\s+/).filter(Boolean).join(' ');
    expect(words(got.raw.highlight)).toBe(words(content(answer)));
  });

  it('text outside any paragraph: a <br> or a block beside it separates, in the message and in the highlight', () => {
    const { answer } = open(`<div>one<br><span>two</span>${chip('SITENAME')}<br>three<div>four</div>five<dl><dt>term</dt><dd>meaning</dd></dl></div>`);
    expect(content(answer).split(/\s+/)).toEqual(['one', 'two', 'three', 'four', 'five', 'term', 'meaning']);
    const got = click(select(node(answer, 'one'), 'one', node(answer, 'meaning'), 'meaning'));
    expect(got.raw.highlight.split(/\s+/)).toEqual(['one', 'two', 'three', 'four', 'five', 'term', 'meaning']);
  });

  it('a word split over two spans is one word in the highlight too', () => {
    const { answer } = open(`<p><span>Refrac</span><span>tion bends</span>${chip('SITENAME')}<span> light</span></p>`);
    expect(click(select(node(answer, 'Refrac'), 'Refrac', node(answer, 'light'), 'light')).raw.highlight).toBe('Refraction bends light');
  });

  // M3: the quote is cleaned exactly as claude.ai's cleaning does it (claude.ts, selectionWithoutExcluded).
  it('a chip and a formula: the quote is the cleaned highlight, the formula as its source; without a chip the formula is still its source', () => {
    const doc0 = loadDom(read('gemini-app-2026-12-content.html'), '/app');
    const formula = Array.from(doc0.querySelectorAll('span[data-math]')).find((m) => m.getAttribute('data-math') === 'ax^2 + bx + c = 0')!.outerHTML;
    const { answer } = open(`<p><span>Roots of </span>${formula}<span> are known.</span>${chip('SITENAME')}<span>Next.</span></p>`);
    const withChip = click(select(node(answer, 'Roots'), 'Roots', node(answer, 'Next'), 'Next'));
    expect(withChip.quote).toBe('Roots of $ax^2 + bx + c = 0$ are known. Next');
    expect(withChip.quote).toBe(withChip.raw.highlight);
    const range = select(node(answer, 'Roots'), 'Roots', node(answer, 'are known'), 'known');
    // v12 Task 13: whole formulas are written as their source with or without a chip (was: the page's own text).
    expect(focal.readFocalAtClick(range, 'drawn text')!.quote).toBe('Roots of $ax^2 + bx + c = 0$ are known');
    // Without a chip or a whole formula the page's own text is still what is quoted.
    const plain = select(node(answer, 'Roots'), 'Roots', node(answer, 'Roots'), 'Roots');
    expect(focal.readFocalAtClick(plain, 'drawn text')!.quote).toBe('drawn text');
  });

  it('code beside a chip keeps its lines and indentation', () => {
    const { answer } = open(
      `<p><span>See this.</span>${chip('SITENAME')}</p><div data-testid="code-block"><div data-suppress-highlight-to-ask=""><span>Python</span><button>content_copy</button></div><div><pre><code><span>def f():</span>\n<span>    </span><span>return 1</span>\n</code></pre></div></div>`,
    );
    const got = click(select(node(answer, 'See this'), 'See', node(answer, 'return'), 'return 1'));
    expect(got.raw.highlight).toBe('See this.\ndef f():\n    return 1');
  });

  it('only the marked span with a button in it is a chip: the same mark without one is still read', () => {
    const { answer } = open('<p><span>Kept</span><span data-hide-from-message-actions=""><span> marked words</span></span></p>');
    expect(content(answer)).toBe('Kept marked words');
  });

  it('two chips and nothing else is the reason, not an explanation of nothing', () => {
    const { answer } = open(`<p><span>Words.</span>${chip('SITEA')}${chip('SITEB')}<span> More.</span></p>`);
    const range = testRange(node(answer, 'SITEA'), 0, node(answer, 'SITEB'), 5);
    expect(focal.readFocalAtClick(range, 'SITEASITEB')).toBeNull();
    expect(focal.whyNotExplainable(range)).toMatch(REASON);
  });
});
