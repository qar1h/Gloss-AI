// Block extraction for ChatGPT messages, checked against the real captured fixtures
// (fixtures/chatgpt-*.html) and against small hand-built DOMs for the shapes the fixtures
// do not contain. Selectors are only ever written from the fixtures.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import { assistantBlocks, blockElementText, userBlocks } from './chatgptBlocks';
import type { Block } from '../rag/types';

function parse(html: string): Document {
  return parseHTML(`<!doctype html><html><body>${html}</body></html>`).document as unknown as Document;
}
function fixtureDoc(name: string): Document {
  return parse(readFileSync(resolve(__dirname, '../../fixtures', name), 'utf8'));
}
function frag(html: string): Element {
  return parse(`<div id="root">${html}</div>`).getElementById('root')!;
}
const types = (blocks: Block[]) => blocks.map((b) => b.type);
const texts = (blocks: Block[]) => blocks.map((b) => b.text);
const joined = (blocks: Block[]) => texts(blocks).join('\n\n');
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;

describe('the real ChatGPT conversation fixture: assistant answers', () => {
  const doc = fixtureDoc('chatgpt-conversation.html');
  const roots = Array.from(doc.querySelectorAll('[data-dil-message-id]'));
  const [palindrome, languages, natural] = roots.map((r) => assistantBlocks(r));

  it('finds the three answers', () => {
    expect(roots).toHaveLength(3);
  });

  it('keeps every code block whole, once, with its newlines, whichever of the four shapes it has', () => {
    // answer 1: a CodeMirror block (13 lines) and a bare <code> "Plain text" block
    const code0 = palindrome!.filter((b) => b.type === 'code');
    expect(code0).toHaveLength(2);
    expect(code0[0]!.text.startsWith('num = 121')).toBe(true);
    expect(code0[0]!.text.split('\n')).toHaveLength(13);
    expect(code0[1]!.text).toBe('Palindrome');

    // answer 2: Python (CodeMirror) plus C, Java and C++ (<pre>)
    const code1 = languages!.filter((b) => b.type === 'code');
    expect(code1).toHaveLength(4);
    expect(code1[1]!.text.startsWith('#include <stdio.h>')).toBe(true);
    expect(code1[1]!.text.split('\n').length).toBeGreaterThan(5);
    expect(code1[2]!.text.startsWith('class Main')).toBe(true);
    expect(code1[3]!.text.startsWith('#include <iostream>')).toBe(true);
    expect(count(joined(languages!), '#include <stdio.h>')).toBe(1);
  });

  it('never carries the code header (language label, Run, Copy, word wrap) into any block', () => {
    for (const blocks of [palindrome!, languages!, natural!]) {
      const all = joined(blocks);
      expect(all).not.toContain('Enable word wrap');
      expect(all).not.toContain('Copy code');
      expect(all).not.toMatch(/\bPython\s+Run\b/);
    }
    // the label is not glued to the first line of code (the v5 "pythonfrom" bug)
    expect(palindrome!.find((b) => b.type === 'code')!.text.startsWith('num = 121')).toBe(true);
  });

  it('turns a table into one list-item per row, cells joined by " | ", header first', () => {
    const header = palindrome!.find((b) => b.text === 'Number | Reversed | Palindrome?');
    expect(header?.type).toBe('list-item');
    expect(palindrome!.some((b) => b.type === 'list-item' && /^121 \| 121 \|/.test(b.text))).toBe(true);
    // not shredded into one-word paragraphs
    expect(palindrome!.some((b) => b.type === 'paragraph' && b.text === 'Reversed')).toBe(false);
    expect(languages!.some((b) => /^Feature \| Python \| C \| Java \| C\+\+$/.test(b.text))).toBe(true);
  });

  it('writes a formula once, as TeX, never as the three renderings KaTeX puts in the DOM', () => {
    const display = natural!.filter((b) => b.text === '$$1, 2, 3, 4, 5, 6, 7, 8, \\ldots$$');
    expect(display).toHaveLength(1);
    expect(display[0]!.type).toBe('paragraph');
    const all = joined(natural!);
    expect(all).toContain('Convention 1: Natural numbers start from 1: $1,2,3,4,\\ldots$');
    expect(all).not.toContain('1 , 2 , 3'); // the MathML text rendering
    expect(all).not.toContain('1,2,3,4,…'); // the visual rendering
  });

  it('keeps headings, paragraphs and nested list items as separate typed blocks, in order', () => {
    expect(palindrome![0]).toEqual({ type: 'paragraph', text: expect.stringMatching(/^A palindrome number/) });
    expect(palindrome![1]).toEqual({ type: 'heading', text: '1. Examples' });
    expect(types(natural!).filter((t) => t === 'heading')).toHaveLength(4);
    expect(natural!.filter((b) => b.type === 'list-item').length).toBeGreaterThan(8);
  });

  it('loses no prose: every word of the visible answer ends up in some block', () => {
    // The chars-captured check that exposed the Claude logic on this DOM (80%/94%/90%).
    for (const [root, blocks] of roots.map((r, i) => [r, [palindrome, languages, natural][i]!] as const)) {
      const clone = root.cloneNode(true) as Element;
      clone.querySelectorAll('.katex-html, [data-markdown-copy="exclude"], svg, button').forEach((n) => n.remove());
      clone.querySelectorAll('[data-code-block]').forEach((n) => n.remove());
      const words = (clone.textContent ?? '').split(/\s+/).filter((w) => /^[A-Za-z]{5,}$/.test(w));
      const text = joined(blocks);
      const missing = words.filter((w) => !text.includes(w));
      expect(missing).toEqual([]);
    }
  });
});

describe('the real ChatGPT conversation fixture: user messages', () => {
  const doc = fixtureDoc('chatgpt-conversation.html');
  const bubbles = Array.from(doc.querySelectorAll('[data-user-message-bubble]'));

  it('reads the plain text, without capture whitespace or carriage returns', () => {
    expect(bubbles).toHaveLength(3);
    const first = userBlocks(bubbles[0]!);
    expect(first).toEqual([{ type: 'paragraph', text: 'Explain palindrome number' }]);
    expect(userBlocks(bubbles[1]!)[0]!.text.startsWith('Tell which language is')).toBe(true);
    for (const b of bubbles) for (const block of userBlocks(b)) expect(block.text).not.toMatch(/\r|^\s|\s$/);
  });

  it('reads the single-message user fixture too', () => {
    const one = fixtureDoc('chatgpt-user-message.html').querySelector('[data-user-message-bubble]')!;
    expect(userBlocks(one)).toEqual([{ type: 'paragraph', text: 'Explain natural number no code right now' }]);
  });
});

describe('the other single-message fixtures', () => {
  it('reads an answer fixture that was captured without its turn wrapper (stream-word spans and all)', () => {
    const root = fixtureDoc('chatgpt-message.html').querySelector('[data-dil-message-id]')!;
    const blocks = assistantBlocks(root);
    expect(blocks[0]).toEqual({ type: 'paragraph', text: expect.stringMatching(/^A natural number is a number we use for counting things\.$/) });
    expect(blocks.some((b) => b.type === 'heading')).toBe(true);
  });

  it('reads a lone code block fixture', () => {
    const code = fixtureDoc('chatgpt-code-message.html').querySelector('[data-code-block]')!;
    const blocks = assistantBlocks(code.parentElement!);
    expect(types(blocks)).toEqual(['code']);
    expect(blocks[0]!.text.split('\n')).toHaveLength(13);
  });
});

describe('assistantBlocks: shapes the fixtures do not contain', () => {
  const katex = (tex: string, visible: string) =>
    `<span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>${visible}</mi></mrow><annotation encoding="application/x-tex"> ${tex} </annotation></semantics></math></span><span class="katex-html" aria-hidden="true">${visible}${visible}</span></span>`;

  it('writes inline math into its paragraph as $TeX$', () => {
    const blocks = assistantBlocks(frag(`<p>Let ${katex('x^2', 'x2')} be small.</p>`));
    expect(blocks).toEqual([{ type: 'paragraph', text: 'Let $x^2$ be small.' }]);
  });

  it('falls back to the MathML text when a formula has no TeX annotation', () => {
    const blocks = assistantBlocks(frag(`<p>See <span class="katex"><span class="katex-mathml"><math><mi>y</mi></math></span><span class="katex-html" aria-hidden="true">yy</span></span> here</p>`));
    expect(blocks[0]!.text).toBe('See $y$ here'); // still marked as a formula
  });

  it('does not mutate the page it reads', () => {
    const root = frag(`<p>Let ${katex('x^2', 'x2')} be.</p>`);
    const before = root.innerHTML;
    assistantBlocks(root);
    expect(root.innerHTML).toBe(before);
  });

  it('splits nested lists into their own items and keeps parent text out of the child', () => {
    const blocks = assistantBlocks(frag(`<ul><li><div><p>Parent</p></div><ul><li><div><p>Child one</p></div></li><li><div><p>Child two</p></div></li></ul></li><li><div><p>Sibling</p></div></li></ul>`));
    expect(blocks).toEqual([
      { type: 'list-item', text: '- Parent' },
      { type: 'list-item', text: '  - Child one' },
      { type: 'list-item', text: '  - Child two' },
      { type: 'list-item', text: '- Sibling' },
    ]);
  });

  it('keeps a code block inside a list item as its own code block, not as text of the item', () => {
    const blocks = assistantBlocks(frag(`<ol><li><p>Run this:</p><div data-code-block="true"><div data-markdown-copy="exclude">Python</div><div data-code-block-source="true"><code>x = 1\ny = 2</code></div></div></li></ol>`));
    expect(blocks).toEqual([
      { type: 'list-item', text: '1. Run this:' },
      { type: 'code', text: 'x = 1\ny = 2' },
    ]);
  });

  it('keeps the leading indentation of a CodeMirror line, and treats a line break inside a line as formatting', () => {
    const messy = "\r\n      print(\r\n      y)\r\n   ";
    const html = `<div data-code-block="true"><div class="cm-content"><div class="cm-line">while x:</div><div class="cm-line">    y = 1</div><div class="cm-line">${messy}</div></div></div>`;
    const blocks = assistantBlocks(frag(html));
    expect(blocks).toEqual([{ type: 'code', text: 'while x:\n    y = 1\nprint( y)' }]);
  });

  it('reads CodeMirror lines in order, keeps blank lines inside, trims blank lines at the ends', () => {
    const lines = ['', 'def f():', '', '    return 1', '', ''].map((l) => `<div class="cm-line">${l}</div>`).join('');
    const blocks = assistantBlocks(frag(`<div data-code-block="true"><div data-markdown-copy="exclude">Python</div><div class="cm-editor"><div class="cm-content">${lines}</div></div></div>`));
    expect(blocks).toEqual([{ type: 'code', text: 'def f():\n\n    return 1' }]);
  });

  it('turns a <pre> outside a code block into code, and a blockquote into a blockquote', () => {
    const blocks = assistantBlocks(frag(`<pre>a\n  b</pre><blockquote><p>quoted words</p></blockquote>`));
    expect(blocks).toEqual([
      { type: 'code', text: 'a\n  b' },
      { type: 'blockquote', text: 'quoted words' },
    ]);
  });

  it('does not lose text that sits in a plain div with no paragraph around it', () => {
    const blocks = assistantBlocks(frag(`<div data-d-component="box"><div>Step 1</div><div><span>digit</span> = 1</div></div>`));
    expect(texts(blocks)).toEqual(['Step 1', 'digit = 1']);
  });

  it('ignores empty elements and interface chrome', () => {
    const blocks = assistantBlocks(frag(`<p></p><p>   </p><div data-markdown-copy="exclude"><p>Copy</p></div><p>Real</p>`));
    expect(blocks).toEqual([{ type: 'paragraph', text: 'Real' }]);
  });

  it('reads a table that has no header section', () => {
    const blocks = assistantBlocks(frag(`<div data-d-component="table"><table><tbody><tr><td><p>a</p></td><td><p>b</p></td></tr><tr><td><p>c</p></td><td><p></p></td></tr></tbody></table></div>`));
    expect(blocks).toEqual([
      { type: 'list-item', text: 'a | b' },
      { type: 'list-item', text: 'c |' },
    ]);
  });
});

describe('assistantBlocks: nothing dropped or glued (F3)', () => {
  it('keeps a code block that sits inside a blockquote', () => {
    const blocks = assistantBlocks(frag('<blockquote><p>See:</p><pre>rm -rf build</pre></blockquote>'));
    expect(blocks).toEqual([
      { type: 'blockquote', text: 'See:' },
      { type: 'code', text: 'rm -rf build' },
    ]);
  });

  it('keeps a list inside a blockquote as list items, without gluing the items together', () => {
    const blocks = assistantBlocks(frag('<blockquote><ul><li>one</li><li>two</li></ul></blockquote>'));
    expect(blocks).toEqual([
      { type: 'list-item', text: '- one' },
      { type: 'list-item', text: '- two' },
    ]);
  });

  it('keeps text that sits directly beside block children', () => {
    expect(assistantBlocks(frag('Intro words here <p>para</p>'))).toEqual([
      { type: 'paragraph', text: 'Intro words here' },
      { type: 'paragraph', text: 'para' },
    ]);
    expect(assistantBlocks(frag('<div data-d-component="box">lead text<div>line two</div> trailing <b>bold</b> words</div>'))).toEqual([
      { type: 'paragraph', text: 'lead text' },
      { type: 'paragraph', text: 'line two' },
      { type: 'paragraph', text: 'trailing bold words' },
    ]);
  });

  it('keeps a formula that sits directly beside block children', () => {
    const katex = '<span class="katex"><span class="katex-mathml"><math><annotation encoding="application/x-tex">x^2</annotation></math></span><span class="katex-html" aria-hidden="true">xx</span></span>';
    expect(assistantBlocks(frag(`Let ${katex} be <p>para</p>`))[0]).toEqual({ type: 'paragraph', text: 'Let $x^2$ be' });
  });

  it('puts a space where block-level children meet, so words are not glued', () => {
    const blocks = assistantBlocks(frag('<ul><li>intro<ul><li>inner</li></ul>outro</li></ul>'));
    expect(blocks).toEqual([
      { type: 'list-item', text: '- intro outro' },
      { type: 'list-item', text: '  - inner' },
    ]);
    expect(assistantBlocks(frag('<p>one<br>two</p>'))).toEqual([{ type: 'paragraph', text: 'one two' }]);
    expect(assistantBlocks(frag('<div><div>alpha</div><div>beta</div></div>')).map((b) => b.text)).toEqual(['alpha', 'beta']);
  });

  it('reads a table nested in a cell once, as its own rows', () => {
    const blocks = assistantBlocks(frag('<table><tr><td>a<table><tr><td>inner</td></tr></table></td><td>b</td></tr></table>'));
    expect(blocks).toEqual([
      { type: 'list-item', text: 'a | b' },
      { type: 'list-item', text: 'inner' },
    ]);
  });

  it('gives the same blocks when the whitespace between block tags is missing, as in a minified live page', () => {
    const html = readFileSync(resolve(__dirname, '../../fixtures/chatgpt-conversation.html'), 'utf8');
    const blockTag = '(?:p|div|li|ul|ol|h[1-6]|table|thead|tbody|tr|td|th|pre|blockquote)';
    const stripped = html
      .replace(new RegExp(`>\\s+<(?=/?${blockTag}\\b)`, 'g'), '><')
      .replace(new RegExp(`(</${blockTag}>)\\s+<`, 'g'), '$1<');
    expect(stripped.length).toBeLessThan(html.length); // it really did strip something
    const read = (source: string) =>
      Array.from(parse(source).querySelectorAll('[data-dil-message-id]')).map((root) => assistantBlocks(root));
    const pretty = read(html);
    const minified = read(stripped);
    expect(minified).toHaveLength(3);
    expect(minified).toEqual(pretty);
  });
});

describe('userBlocks: shapes the fixtures do not contain', () => {
  const bubble = (inner: string) => frag(`<div data-user-message-bubble="true"><div class="whitespace-pre-wrap">${inner}</div></div>`).firstElementChild!;

  it('splits on blank lines into paragraphs and keeps single line breaks (pasted code, lists)', () => {
    const blocks = userBlocks(bubble('first line\r\nsecond line\r\n\r\n\r\nnext   paragraph  '));
    expect(blocks).toEqual([
      { type: 'paragraph', text: 'first line\nsecond line' },
      { type: 'paragraph', text: 'next   paragraph' },
    ]);
  });

  it('gives no blocks for an attachment-only message', () => {
    expect(userBlocks(frag(`<div data-user-message-bubble="true"><img alt="file.png" src="x"></div>`).firstElementChild!)).toEqual([]);
    expect(userBlocks(bubble('  \r\n  '))).toEqual([]);
  });
});

describe('blockElementText', () => {
  it('gives the text of the block a highlight sits in, with formulas as TeX and code with its newlines', () => {
    const root = frag(`<p id="p">Use <span class="katex"><span class="katex-mathml"><math><annotation encoding="application/x-tex">a+b</annotation></math></span><span class="katex-html" aria-hidden="true">a+b a+b</span></span> now</p><pre id="c">x\n y</pre><ul><li id="l"><p>own</p><ul><li><p>nested</p></li></ul></li></ul>`);
    expect(blockElementText(root.querySelector('#p')!)).toBe('Use $a+b$ now');
    expect(blockElementText(root.querySelector('#c')!)).toBe('x\n y');
    expect(blockElementText(root.querySelector('#l')!)).toBe('own'); // not the nested item's text
  });
});

// Web citations (seen live 2026-12-05, chat with one source pill): the source-link pill's text
// ("TVS Motor Company+1") leaked into the prompt as part of the sentence. The DOM below copies the
// live probe's path from the pill's text node up to the list item, tags and attribute names exactly
// (values only where the probe gave them). The captured fixture test is added when it arrives.
describe('web citation pills', () => {
  const pill = (label: string) =>
    `<span data-d-component="popover-trigger" role="button" aria-haspopup="dialog" aria-expanded="false" data-state="closed">` +
    `<span data-d-component="box"><div data-pill="" data-d-component="badge" data-variant="soft" data-d-hoverable="">` +
    `<span><span data-d-component="text">${label}</span></span></div></span></span>`;
  const answer = (inner: string) =>
    frag(
      `<div data-dil-source-message-id="m" data-markdown-copy="contents"><div><div data-theme="light">` +
        `<div data-dil-response="" data-dil-message-id="m"><ul data-d-component="list"><li data-d-component="list-item">` +
        `<div><div data-d-component="label"><p data-d-component="text"><span data-d-component="text">${inner}</span></p></div></div>` +
        `</li></ul></div></div></div></div>`,
    );

  it('drops the pill and keeps the sentence around it', () => {
    const root = answer(`The meter starts counting from 0 km when this warning appears. ${pill('Example Source+1')}`);
    const text = joined(assistantBlocks(root));
    expect(text).toBe('- The meter starts counting from 0 km when this warning appears.'); // the probe path's list item
  });

  it('keeps the words on both sides when the pill sits mid-sentence', () => {
    const root = answer(`Water boils at about 93 °C ${pill('Example Source')} at that altitude.`);
    expect(joined(assistantBlocks(root))).toBe('- Water boils at about 93 °C at that altitude.');
  });

  it('drops it from the paragraph around a highlight too', () => {
    const root = answer(`Before the pill. ${pill('Example Source+1')}`);
    expect(blockElementText(root.querySelector('p')!)).toBe('Before the pill.');
  });

  // The rule needs BOTH: the popover trigger (a control) and a pill inside it. A pill alone is answer
  // content in the old conversation fixture ("Step 1 … Digit = 1" cards).
  it('keeps a pill that is not inside a popover trigger (answer content)', () => {
    const root = frag(
      `<p data-d-component="text"><span data-d-component="text">Digit = <span data-pill="" data-d-component="badge">1</span></span></p>`,
    );
    expect(joined(assistantBlocks(root))).toBe('Digit = 1');
  });

  it('keeps a popover trigger with no pill (a link in the sentence, as in chatgpt-citations.html)', () => {
    const root = frag(
      `<p data-d-component="text">The <span data-d-component="popover-trigger" role="button">Andes</span> are high.</p>`,
    );
    expect(joined(assistantBlocks(root))).toBe('The Andes are high.');
  });

  it('still reads the old fixture\'s pill badges, which are answer content', () => {
    const doc = fixtureDoc('chatgpt-conversation.html');
    const all = Array.from(doc.querySelectorAll('[data-dil-message-id]')).map((r) => joined(assistantBlocks(r))).join('\n');
    const pills = Array.from(doc.querySelectorAll('[data-pill]'));
    expect(pills).toHaveLength(3);
    for (const p of pills) expect(all).toContain(p.textContent!.replace(/\s+/g, ' ').trim());
  });
});

// Reader-wide rule (2026-12-08), seen live here: a <style> inside the interactive graph widget put
// ~900 characters of CSS into a prompt. The fixtures can't show it (the capture helper strips
// <style> and <script>), so the DOMs are hand-built.
describe('style, script, noscript and template are never read', () => {
  const JUNK =
    '<style>.graphable-junk { position: relative }</style><script>junkScript()</script>' +
    '<noscript>junk noscript</noscript><template><p>junk template</p></template>';

  it('in an answer: inline in a paragraph, as a block of its own, and in a list item', () => {
    const root = frag(
      `<p data-d-component="text">Kept before. ${JUNK} Kept after.</p>${JUNK}<ul><li>Item ${JUNK} kept.</li></ul>` +
        `<div data-d-component="box"><div>Card ${JUNK}</div><div>text</div></div>`,
    );
    const text = joined(assistantBlocks(root));
    expect(text).not.toMatch(/junk/i);
    expect(text).toContain('Kept before. Kept after.');
    expect(text).toContain('Item kept.');
    expect(text).toContain('Card');
    expect(blockElementText(root.querySelector('p')!)).toBe('Kept before. Kept after.');
    expect(blockElementText(root.querySelector('li')!)).toBe('Item kept.');
  });

  it('in a question', () => {
    const bubble = frag(`<div data-user-message-bubble=""><div class="whitespace-pre-wrap">Asked ${JUNK}here</div></div>`);
    expect(joined(userBlocks(bubble))).not.toMatch(/junk/i);
    expect(joined(userBlocks(bubble))).toContain('Asked');
  });
});

// List numbers are drawn by CSS, not in the DOM text (src/sites/listMarkers.ts). Seen live
// 2026-12-12: an <ol> "1. Saturn 2. Jupiter 3. Uranus" was read as "Saturn", "Jupiter", "Uranus".
describe('list items keep their markers (numbers for <ol>, "-" for <ul>)', () => {
  it('numbers the ordered list of the real conversation fixture, 1 to 5', () => {
    const doc = fixtureDoc('chatgpt-conversation.html');
    const blocks = Array.from(doc.querySelectorAll('[data-dil-message-id]')).flatMap((r) => assistantBlocks(r));
    // Only list items: some headings of this chat start with a number of their own ("1. Quadratic …").
    const numbered = texts(blocks.filter((b) => b.type === 'list-item')).filter((t) => /^\d+\. /.test(t));
    expect(numbered.map((t) => t.split(' ')[0])).toEqual(['1.', '2.', '3.', '4.', '5.']);
    expect(numbered[0]!.startsWith('1. Store the original')).toBe(true);
    // Every <ul> item at the top level gets "- ", a nested one is indented under its parent.
    expect(texts(blocks).some((t) => t.startsWith('- num = 121'))).toBe(true);
    expect(texts(blocks).some((t) => t.startsWith('  - Example:'))).toBe(true);
  });

  it('respects <ol start>, and never marks a table row', () => {
    const blocks = assistantBlocks(frag('<ol start="3"><li><p>Saturn</p></li><li><p>Jupiter</p></li></ol><table><tr><td>a</td><td>b</td></tr></table>'));
    expect(texts(blocks)).toEqual(['3. Saturn', '4. Jupiter', 'a | b']);
  });

  it('the widget fixture\'s "Where:" list is a "-" list; its table rows are unmarked', () => {
    const doc = fixtureDoc('chatgpt-code-math-table.html');
    const blocks = assistantBlocks(doc.querySelector('[data-markdown-text-style="assistant-message"]')!);
    expect(texts(blocks)).toContain('- $a$ = coefficient of $x^2$');
    expect(texts(blocks)).toContain('a, b, c | Equation | Roots');
  });
});
