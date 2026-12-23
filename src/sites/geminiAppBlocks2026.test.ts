// The Gemini app reader on the 2026-12 layout (v12 Task G), checked against the captures of that
// layout (fixtures/gemini-app-2026-12-*.html, from throwaway chats) and small hand-built DOMs that copy
// their structure. Selectors are only ever written from the fixtures.
//
// The layout has no custom elements and generated classes: a message is a
// `section[data-test-id="user-query"|"model-response"]`, an answer's text is inside
// `[data-model-response-turn-id]`, and the answer text is split into `span[data-stream-chunk]` pieces
// whose boundaries can fall inside a word. So besides the accounting (every text node read or in a named
// exclusion), each answer's read text must equal its own text minus the exclusions, space for space:
// a seam put at a chunk boundary (or one dropped) is a broken word in the index and the prompt, with
// nothing logged.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { describe, expect, it } from 'vitest';
import {
  EXCLUSIONS,
  OUTSIDE_ANSWER_BODY,
  accountAnswer,
  accountUser,
  answerBlocks,
  exclusionOf,
  paragraphElementFor,
  paragraphText,
  userBlocks,
  type TextAccount,
} from './geminiAppBlocks';
import type { Block } from '../rag/types';

const FIXTURES = resolve(__dirname, '../../fixtures');
const NEW_FIXTURES = ['content', 'multiline-question', 'ran-code', 'ran-code-open', 'sources', 'sources-reloaded', 'stopped', 'streaming'].map(
  (n) => `gemini-app-2026-12-${n}.html`,
);

function parse(html: string): Document {
  return parseHTML(`<!doctype html><html><body>${html}</body></html>`).document as unknown as Document;
}
function fixtureDoc(name: string): Document {
  return parse(readFileSync(resolve(FIXTURES, name), 'utf8'));
}
const QUESTION = 'section[data-test-id="user-query"]';
const ANSWER = 'section[data-test-id="model-response"]';
const questionsOf = (doc: Document) => Array.from(doc.querySelectorAll(QUESTION));
const answersOf = (doc: Document) => Array.from(doc.querySelectorAll(ANSWER));
const texts = (blocks: Block[]) => blocks.map((b) => b.text);
const joined = (blocks: Block[]) => texts(blocks).join('\n\n');
const problems = (account: TextAccount[]) => account.filter((a) => a.mark === 'unread' || a.mark.startsWith('unfamiliar'));
const describeProblems = (account: TextAccount[]) => problems(account).map((a) => `${a.mark} (${a.length} chars) at ${a.path}`);
const collapse = (t: string) => t.replace(/\s+/g, ' ').trim();

describe('the 2026-12 fixtures', () => {
  it('have the new layout and none of the old one', () => {
    for (const name of NEW_FIXTURES) {
      const doc = fixtureDoc(name);
      expect(doc.querySelectorAll('[data-chat-scrollport] article').length, name).toBe(1);
      for (const old of ['infinite-scroller', 'user-query', 'model-response', 'message-content']) {
        expect(doc.querySelectorAll(old).length, `${name}: ${old}`).toBe(0);
      }
      // Question then answer, alternating: a question section is always followed by its answer.
      const kinds = Array.from(doc.querySelectorAll(`${QUESTION}, ${ANSWER}`)).map((s) => s.getAttribute('data-test-id'));
      expect(kinds.length, name).toBeGreaterThan(0);
      kinds.forEach((k, i) => expect(k, `${name} #${i}`).toBe(i % 2 === 0 ? 'user-query' : 'model-response'));
      // One answer body per answer.
      for (const a of answersOf(doc)) expect(a.querySelectorAll('[data-model-response-turn-id]').length, name).toBe(1);
    }
  });
});

describe('accounting: every piece of text in every 2026-12 turn is read or in a named exclusion', () => {
  for (const name of NEW_FIXTURES) {
    it(name, () => {
      const doc = fixtureDoc(name);
      for (const q of questionsOf(doc)) expect(describeProblems(accountUser(q))).toEqual([]);
      for (const a of answersOf(doc)) expect(describeProblems(accountAnswer(a))).toEqual([]);
    });
  }

  it('nothing in the fixtures sits beside an answer body except the action bar (so that rule has nothing to hide there)', () => {
    for (const name of NEW_FIXTURES) {
      for (const a of answersOf(fixtureDoc(name))) {
        expect(accountAnswer(a).filter((x) => x.mark === `excluded ${OUTSIDE_ANSWER_BODY.name}`), name).toEqual([]);
      }
    }
  });
});

/**
 * An answer's own text, built independently of the reader: its text nodes in order, a space at every
 * block-level element's edges, every excluded part replaced by a space, and every formula by its source
 * as the reader writes it. Inline elements (spans, the stream chunks, b, a, …) add nothing.
 */
function ownText(root: Element): string {
  const BLOCK = /^(div|p|li|ul|ol|h[1-6]|table|thead|tbody|tr|td|th|pre|section|blockquote|br|article)$/;
  let out = '';
  const walk = (node: Node): void => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) {
        out += child.textContent ?? '';
        continue;
      }
      if (child.nodeType !== 1) continue;
      const el = child as Element;
      if (exclusionOf(el)) {
        out += ' ';
        continue;
      }
      if (el.hasAttribute('data-math')) {
        const tex = collapse(el.getAttribute('data-math')!);
        out += el.tagName.toLowerCase() === 'div' ? ` $$${tex}$$ ` : `$${tex}$`;
        continue;
      }
      const block = BLOCK.test(el.tagName.toLowerCase());
      if (block) out += ' ';
      walk(el);
      if (block) out += ' ';
    }
  };
  walk(root);
  return out;
}

/** The reader's blocks as one line: list markers and table separators (which the reader adds) taken off. */
function readLine(blocks: Block[]): string {
  return blocks
    .map((b) => (b.type === 'list-item' ? b.text.replace(/^\s*(?:-|\d+\.) /, '').replace(/ \| /g, ' ') : b.text))
    .join(' ');
}

/** Whitespace collapsed; a space before closing punctuation dropped (where an excluded chip sat). */
const normal = (t: string) => collapse(t).replace(/ (?=[,.;:!?)\]])/g, '');

// Live check G11 (2026-12-20): a question typed with Shift+Enter is one `p` per line, with the typed spaces
// in its text (white-space: pre-wrap). The line breaks were kept, the indentation was not.
describe('a question with several lines (2026-12)', () => {
  const question = (lines: string[]) =>
    parse(
      `<section data-test-id="user-query"><div data-testid="user-prompt-bubble"><div data-testid="user-prompt-content">${lines
        .map((l) => `<p dir="ltr">${l}</p>`)
        .join('')}</div></div></section>`,
    ).querySelector('section')!;

  it('the capture: every line as it was typed, indentation and all', () => {
    const q = questionsOf(fixtureDoc('gemini-app-2026-12-multiline-question.html'))[0]!;
    const typed = Array.from(q.querySelectorAll('[data-testid="user-prompt-content"] > p')).map((p) => p.textContent!.replace(/\s+$/, ''));
    expect(typed).toHaveLength(4);
    expect(typed[2]).toBe('    total = a + b');
    expect(userBlocks(q)).toEqual([{ type: 'paragraph', text: typed.join('\n') }]);
  });

  it('every question of every 2026-12 capture: its lines, word for word', () => {
    for (const name of NEW_FIXTURES) {
      for (const q of questionsOf(fixtureDoc(name))) {
        const own = Array.from(q.querySelectorAll('[data-testid="user-prompt-content"] > p')).map((p) => collapse(p.textContent!)).join(' ');
        expect(collapse(joined(userBlocks(q))), name).toBe(collapse(own));
      }
    }
  });

  it('spaces and tabs at the start are kept, also on the first line; at the end they are not', () => {
    expect(texts(userBlocks(question(['\tif x:', '\t\treturn 1  ', '  done'])))).toEqual(['\tif x:\n\t\treturn 1\n  done']);
  });

  it('an empty line (or one of spaces only) between two lines of code stays one empty line, the indentation after it kept', () => {
    for (const empty of ['', '<br>', '    ']) {
      expect(joined(userBlocks(question(['def f():', '    a = 1', empty, '    return a']))), JSON.stringify(empty)).toBe('def f():\n    a = 1\n\n    return a');
    }
  });

  it('the old layout is read as before', () => {
    const old = parse('<user-query><p class="query-text-line">   two  words</p><p class="query-text-line">  next</p></user-query>').querySelector('user-query')!;
    expect(texts(userBlocks(old))).toEqual(['two words\nnext']);
  });
});

describe('no words lost, none broken: each answer reads as its own text minus the exclusions, space for space', () => {
  for (const name of NEW_FIXTURES) {
    it(name, () => {
      for (const a of answersOf(fixtureDoc(name))) {
        expect(normal(readLine(answerBlocks(a)))).toBe(normal(ownText(a)));
      }
    });
  }

  it('the stopped answer is split into hundreds of stream chunks, and words across their edges stay whole', () => {
    const answer = answersOf(fixtureDoc('gemini-app-2026-12-stopped.html'))[0]!;
    const chunks = answer.querySelectorAll('[data-stream-chunk]');
    expect(chunks.length).toBeGreaterThan(700);
    const text = joined(answerBlocks(answer));
    // Every pair of neighbouring chunks reads exactly as they are written, with no space added or lost.
    let pairs = 0;
    for (const chunk of Array.from(chunks)) {
      const next = chunk.nextElementSibling;
      if (!next?.hasAttribute('data-stream-chunk')) continue;
      const pair = collapse(`${chunk.textContent}${next.textContent}`);
      if (pair.length < 6 || pair.includes('$')) continue;
      expect(text, pair).toContain(pair);
      pairs++;
    }
    expect(pairs).toBeGreaterThan(500);
  });

  it('a chunk boundary inside a word never becomes a space, wherever the chunks sit', () => {
    const body = (inner: string) =>
      parse(`<section data-test-id="model-response"><div data-model-response-turn-id="r_1"><div>${inner}</div></div></section>`).querySelector(
        'section',
      )!;
    const chunks = '<span data-stream-chunk="0">Meas</span><span data-stream-chunk="1">uring</span><span data-stream-chunk="2"> the clock</span>';
    expect(texts(answerBlocks(body(`<p><span>${chunks}</span></p>`)))).toEqual(['Measuring the clock']);
    expect(texts(answerBlocks(body(`<h3><span>${chunks}</span></h3>`)))).toEqual(['Measuring the clock']);
    // Directly in a container (not seen, but nothing rules it out): still one word.
    expect(texts(answerBlocks(body(`<div>${chunks}</div>`)))).toEqual(['Measuring the clock']);
  });
});

describe('the 2026-12 exclusions on the real fixtures', () => {
  it('the stop notice is not read; the stopped answer is read like any other (decision 11)', () => {
    const answer = answersOf(fixtureDoc('gemini-app-2026-12-stopped.html'))[0]!;
    const notice = answer.querySelector('[data-suppress-highlight-to-ask][role="status"]')!;
    expect(notice.closest('[data-model-response-turn-id]')).not.toBeNull(); // inside the answer body
    expect(notice.textContent!.trim()).toMatch(/stopped/i);
    const text = joined(answerBlocks(answer));
    expect(text).not.toContain(notice.textContent!.trim());
    expect(text.length).toBeGreaterThan(2000);
    expect(accountAnswer(answer).some((a) => a.mark === 'excluded status notice')).toBe(true);
  });

  // Both captures of one answer: right after streaming, and after a reload (live check G6). Chips are
  // found here by what is drawn (the marked span holding a button), never by a data-stream-* attribute.
  it.each(['sources', 'sources-reloaded'])('citation chips are not read (no site names in the sentence); inline links are (%s)', (name) => {
    const answer = answersOf(fixtureDoc(`gemini-app-2026-12-${name}.html`))[0]!;
    const chips = Array.from(answer.querySelectorAll('span[data-hide-from-message-actions]')).filter((c) => c.firstElementChild?.tagName === 'BUTTON');
    expect(chips).toHaveLength(9);
    const text = joined(answerBlocks(answer));
    for (const chip of chips) {
      const name = collapse(chip.textContent!);
      expect(name.length).toBeGreaterThan(2);
      // A site name can also be a word of the answer, so the check is the accounting: every text node
      // of every chip is left out by the citation-chip rule.
      for (const a of accountAnswer(answer).filter((x) => chip.contains(x.node))) expect(a.mark).toBe('excluded citation chip');
    }
    const links = Array.from(answer.querySelectorAll('a[data-test-id="inline-prose-link"]'));
    expect(links).toHaveLength(5);
    for (const link of links) expect(text).toContain(collapse(link.textContent!));
    // The sentence a chip followed ends where it ended: the chip's name is not glued onto it.
    let checked = 0;
    for (const chip of chips) {
      const name = collapse(chip.textContent!);
      const before = collapse(chip.closest('p')!.textContent!).slice(0, -name.length).trim();
      expect(text).toContain(before);
      for (const glue of ['', ' ']) expect(text).not.toContain(`${before}${glue}${name}`);
      checked++;
    }
    expect(checked).toBe(9);
  });

  it('the action bar and the question buttons are not read', () => {
    const doc = fixtureDoc('gemini-app-2026-12-content.html');
    for (const a of answersOf(doc)) {
      const bar = a.querySelector('[data-testid="chat-response-action-bar"]')!;
      expect(bar.textContent).toContain('thumb_up');
      expect(joined(answerBlocks(a))).not.toContain('thumb_up');
      expect(accountAnswer(a).filter((x) => bar.contains(x.node)).every((x) => x.mark === 'excluded response action bar')).toBe(true);
    }
    for (const q of questionsOf(doc)) {
      const question = joined(userBlocks(q));
      expect(question).not.toMatch(/content_copy|\bedit\b/);
      expect(question).toBe(collapse(q.querySelector('[data-testid="user-prompt-content"]')!.textContent!));
    }
  });

  it('code labels and buttons are not code: a code block is exactly its pre, indentation kept', () => {
    const answer = answersOf(fixtureDoc('gemini-app-2026-12-content.html'))[1]!;
    const code = answerBlocks(answer).filter((b) => b.type === 'code');
    const pres = Array.from(answer.querySelectorAll('pre'));
    expect(code).toHaveLength(2);
    code.forEach((c, i) => expect(c.text).toBe(pres[i]!.textContent!.replace(/\r\n?/g, '\n').replace(/\s+$/, '')));
    const lines = code[0]!.text.split('\n');
    for (const indent of [4, 8, 12, 16]) expect(lines.some((l) => new RegExp(`^ {${indent}}\\S`).test(l)), `${indent}`).toBe(true);
    expect(code[0]!.text.startsWith('Python')).toBe(false);
    expect(code[1]!.text.startsWith('Bash')).toBe(false);
    expect(joined(answerBlocks(answer))).not.toMatch(/content_copy|arrow_circle_down/);
  });
});

// v12 Task 15b item 2 (live check of c5412da): in the 2026-12 layout code the model ran sits in
// `div[data-testid="ice-code-block"]`: a "Show code" toggle (a button whose text is "Show code" plus the
// Material icon name "code"), then a panel with the code (`[data-testid="code-block"]`, like an ordinary
// code block) and its output (`role=region`, "Code output"). The panel is in the page whether "Show code"
// is open or not (only `aria-hidden`, `inert` and `aria-expanded` change). The old rule (a `code-block`
// tag holding `.code-result-divider`) matched nothing there, so the toggle text, the code and its output
// were read into the message ("Show codecode\nimport math …5.0"), the index and every prompt. Decision 8
// stands: left out whole, decided per block, never by view state.
describe('code the model ran (2026-12): left out whole, the ordinary code block beside it read', () => {
  const [closed, open] = ['ran-code', 'ran-code-open'].map((n) => `gemini-app-2026-12-${n}.html`);

  it.each([closed!, open!])('%s: no toggle label, no ran code, no output; the ordinary block is read exactly', (name) => {
    const answer = answersOf(fixtureDoc(name))[0]!;
    const ran = answer.querySelector('[data-testid="ice-code-block"]')!;
    expect(ran.querySelector('[data-testid="toggle-code-button"]')).not.toBeNull();
    const ranPre = ran.querySelectorAll('pre');
    expect(ranPre).toHaveLength(2); // the code and its output, in the page even when closed
    const blocks = answerBlocks(answer);
    const text = joined(blocks);
    expect(text).not.toMatch(/Show code|Hide code|code_off|Code output/);
    expect(text).not.toContain('c = math.sqrt');
    const ordinary = Array.from(answer.querySelectorAll('[data-testid="code-block"]')).filter((cb) => !ran.contains(cb));
    expect(ordinary).toHaveLength(1);
    const code = blocks.filter((b) => b.type === 'code');
    expect(code).toEqual([{ type: 'code', text: ordinary[0]!.querySelector('pre')!.textContent!.replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+/, '').replace(/\s+$/, '') }]);
    const account = accountAnswer(answer);
    const inRan = account.filter((a) => ran.contains(a.node));
    expect(inRan.length).toBeGreaterThan(5);
    expect(new Set(inRan.map((a) => a.mark))).toEqual(new Set(['excluded code the model ran']));
    expect(blocks.length).toBeGreaterThan(3);
  });

  it('the closed and the open capture read to the same blocks (the rule ignores view state)', () => {
    expect(answerBlocks(answersOf(fixtureDoc(open!))[0]!)).toEqual(answerBlocks(answersOf(fixtureDoc(closed!))[0]!));
  });

  it('flipping the view state in place changes nothing', () => {
    const answer = answersOf(fixtureDoc(closed!))[0]!;
    const before = answerBlocks(answer);
    const panel = answer.querySelector('[data-testid="ice-code-block"] [inert]')!;
    expect(panel.getAttribute('aria-hidden')).toBe('true');
    panel.removeAttribute('inert');
    panel.setAttribute('aria-hidden', 'false');
    answer.querySelector('[data-testid="toggle-code-button"]')!.setAttribute('aria-expanded', 'true');
    expect(answerBlocks(answer)).toEqual(before);
  });

  it('the rule is per block: an ordinary 2026-12 code block is never matched', () => {
    for (const name of NEW_FIXTURES) {
      for (const cb of Array.from(fixtureDoc(name).querySelectorAll('[data-testid="code-block"]'))) {
        if (cb.closest('[data-testid="ice-code-block"]')) continue;
        expect(exclusionOf(cb)?.name, name).not.toBe('code the model ran');
      }
    }
  });
});

// A reload drops every data-stream-* attribute (seen live 2026-12-20: the same chat had them right after
// streaming and none after a reload), so nothing that is read may depend on one.
describe('the same text with and without the data-stream-* attributes', () => {
  it('the streamed and the reloaded capture of one answer read to the same blocks', () => {
    const [streamed, reloaded] = ['sources', 'sources-reloaded'].map((n) => fixtureDoc(`gemini-app-2026-12-${n}.html`));
    const streamAttributes = (doc: Document) => (doc.body.innerHTML.match(/ data-stream-/g) ?? []).length;
    expect(streamAttributes(streamed!)).toBeGreaterThan(0);
    expect(streamAttributes(reloaded!)).toBe(0);
    expect(answerBlocks(answersOf(reloaded!)[0]!)).toEqual(answerBlocks(answersOf(streamed!)[0]!));
    expect(userBlocks(questionsOf(reloaded!)[0]!)).toEqual(userBlocks(questionsOf(streamed!)[0]!));
  });

  it.each(NEW_FIXTURES)('%s: the attributes taken off, the same blocks', (name) => {
    const html = readFileSync(resolve(FIXTURES, name), 'utf8');
    const kept = parse(html);
    const bare = parse(html);
    for (const el of Array.from(bare.querySelectorAll('*'))) {
      for (const a of Array.from(el.attributes)) if (a.name.startsWith('data-stream-')) el.removeAttribute(a.name);
    }
    const all = (doc: Document) => [...questionsOf(doc).map((q) => userBlocks(q)), ...answersOf(doc).map((a) => answerBlocks(a))];
    expect(all(bare)).toEqual(all(kept));
    for (const a of answersOf(bare)) expect(describeProblems(accountAnswer(a))).toEqual([]);
  });

  it('a span directly in a container joins its neighbours as it is written, with or without the attribute', () => {
    const body = (inner: string) =>
      parse(`<section data-test-id="model-response"><div data-model-response-turn-id="r_1"><div>${inner}</div></div></section>`).querySelector('section')!;
    expect(texts(answerBlocks(body('<div><span>Meas</span><span>uring</span><span> the clock</span></div>')))).toEqual(['Measuring the clock']);
  });
});

describe('the 2026-12 fixtures: what is read', () => {
  const content = () => answersOf(fixtureDoc('gemini-app-2026-12-content.html'));

  it('headings, paragraphs, bulleted lists (nested ones indented) and numbered lists with their markers', () => {
    const blocks = answerBlocks(content()[0]!);
    expect(blocks[0]).toEqual({ type: 'heading', text: 'How a Bicycle Gear Works' });
    const items = texts(blocks.filter((b) => b.type === 'list-item'));
    expect(items.filter((t) => t.startsWith('- '))).toHaveLength(3);
    expect(items.filter((t) => t.startsWith('  - '))).toHaveLength(1);
    expect(items.filter((t) => /^\d+\. /.test(t)).map((t) => t.split(' ')[0])).toEqual(['1.', '2.', '3.']);
    // The site's own drawn numbers are not read on top of the reader's.
    expect(items.some((t) => /^\d+\. \d+\./.test(t))).toBe(false);
    expect(items[0]).toMatch(/^- Front chainrings are attached/);
  });

  it('a table is one list-item per row, header first, cells joined with " | "', () => {
    const blocks = answerBlocks(content()[0]!);
    const rows = Array.from(content()[0]!.querySelectorAll('table tr'));
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      const cells = Array.from(row.children).map((c) => collapse(c.textContent!));
      expect(blocks).toContainEqual({ type: 'list-item', text: cells.join(' | ') });
    }
    expect(joined(blocks)).not.toContain('more_horiz');
  });

  it('math once, from its source: display math $$…$$ as a block of its own, inline math $…$', () => {
    const answer = content()[2]!;
    const blocks = answerBlocks(answer);
    expect(blocks).toContainEqual({ type: 'paragraph', text: '$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$' });
    const text = joined(blocks);
    for (const tex of ['a', 'b', 'c', 'ax^2 + bx + c = 0', 'a \\neq 0']) expect(text).toContain(`$${tex}$`);
    expect(text).toContain('Here, $a$, $b$, and $c$ are the coefficients');
    // The MathML annotation (the same TeX again) and the glyphs are not read.
    expect(text.split('\\frac').length - 1).toBe(1);
    expect(accountAnswer(answer).filter((a) => a.node.parentElement!.closest('[data-math]')).every((a) => a.mark === 'formula')).toBe(true);
  });

  it('a div formula is display math and a span formula inline, in every fixture of both layouts (the rule the reader uses)', () => {
    const all = ['gemini-app-formula.html', 'gemini-app-math.html', 'gemini-app-prose.html', 'gemini-app-2026-12-content.html'];
    let display = 0;
    for (const name of all) {
      for (const el of Array.from(fixtureDoc(name).querySelectorAll('[data-math]'))) {
        const tag = el.tagName.toLowerCase();
        expect(['div', 'span'], name).toContain(tag);
        const saysDisplay = el.classList.contains('math-block') || el.querySelector('math[display="block"]') !== null;
        expect(saysDisplay, `${name}: ${tag}`).toBe(tag === 'div');
        if (tag === 'div') display++;
      }
    }
    expect(display).toBeGreaterThan(1);
  });

  it('the paragraph around a selection is its block as indexed: a list item, a table row, a code block, a display formula', () => {
    const [first, second, third] = content();
    const blocks = answerBlocks(first!);
    const li = first!.querySelector('li p')!;
    expect(paragraphElementFor(li.firstChild!)!.tagName.toLowerCase()).toBe('li');
    expect(texts(blocks)).toContain(paragraphText(paragraphElementFor(li.firstChild!)!).replace(/^/, '- '));
    const td = first!.querySelector('td p span')!;
    expect(texts(blocks)).toContain(paragraphText(paragraphElementFor(td.firstChild!)!));
    const code = second!.querySelector('pre code span')!;
    expect(paragraphText(paragraphElementFor(code.firstChild!)!)).toContain('\n    pairs = []');
    const glyph = third!.querySelector('div[data-math] [aria-hidden="true"] span span')!;
    expect(paragraphText(paragraphElementFor(glyph)!)).toBe('$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$');
  });

  it('the streaming answer reads what has arrived (the adapter decides it is not finished)', () => {
    const answer = answersOf(fixtureDoc('gemini-app-2026-12-streaming.html'))[0]!;
    expect(answer.getAttribute('data-turn-status')).toBe('streaming');
    expect(joined(answerBlocks(answer)).length).toBeGreaterThan(1000);
  });
});

describe('an unknown part in the 2026-12 layout', () => {
  const section = (bodyInner: string, beside = '') =>
    parse(
      `<section data-test-id="model-response" data-turn-status="settled">${beside}` +
        `<div data-model-response-turn-id="r_1"><div><div><div><p><span>Kept.</span></p></div>${bodyInner}</div></div></div>` +
        `<div data-testid="chat-response-action-bar" role="toolbar"><button><span>thumb_up</span></button></div></section>`,
    ).querySelector('section')!;

  it('beside the answer body (a thinking panel or a version switcher would sit there, say): left out, and accounted by name', () => {
    const answer = section('', '<div><button>Show thinking</button><div><p>THOUGHTS about the question</p></div></div>');
    expect(texts(answerBlocks(answer))).toEqual(['Kept.']);
    const marks = accountAnswer(answer).filter((a) => /THOUGHTS|Show thinking/.test(a.node.textContent!)).map((a) => a.mark);
    expect(marks).toEqual(['excluded outside the answer body', 'excluded outside the answer body']);
  });

  it('inside the body, an unknown stream block, an unnamed site-marked part or a button: still read, but reported as unfamiliar', () => {
    const answer = section(
      '<div><div data-stream-block="assistant_boq_bard_application_ast_Flight"><p>Flight text</p></div></div>' +
        '<div><span data-hide-from-message-actions>Marked</span></div><div><button>Pressable</button></div>',
    );
    expect(texts(answerBlocks(answer))).toEqual(['Kept.', 'Flight text', 'Marked', 'Pressable']);
    expect(problems(accountAnswer(answer)).map((a) => a.mark)).toEqual([
      'unfamiliar [data-stream-block] of an unknown kind',
      'unfamiliar [data-hide-from-message-actions]',
      'unfamiliar button',
    ]);
  });

  it('the new exclusions are all backed by a 2026-12 fixture', () => {
    const names = [
      'response action bar',
      'question actions',
      'status notice',
      'code label and buttons',
      'citation chip',
      'list marker',
      'table options',
      'question expand toggle',
    ];
    for (const name of names) {
      const e = EXCLUSIONS.find((x) => x.name === name);
      expect(e, name).toBeDefined();
      expect(e!.seenIn.every((f) => f.startsWith('gemini-app-2026-12-')), name).toBe(true);
    }
  });
});
