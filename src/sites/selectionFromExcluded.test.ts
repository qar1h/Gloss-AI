// v12 Task 15c fix 1 (live check 16 FAILED): a selection that starts inside a part the reader leaves out
// and ends in readable text (or the mirror) was refused with that part's reason. Seen live on the Gemini
// app's 2026-12 layout: a drag from the "Show code" toggle of code the model ran into the next paragraph
// gave the right quote ("In a right triangle, the relationshi…") but the popup said "This is code the
// model ran… which I don't read". The click asked the site about the selection's START only, and the
// start was inside the excluded part.
//
// The ruling: if any words outside the excluded part remain after cleaning, they are explained (the
// highlight and the <paragraph> are what those words alone give); a part's reason is given only when the
// WHOLE selection lies inside it. Each site's `adjustSelection` now moves an end that lies inside such a
// part onto the readable text the selection holds; the highlight is still cleaned from the range the user
// made. Checked on all three sites, through the click's own functions (readFocal.ts) and the real
// adapters, against real fixtures.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { comparePoints } from './formulaSelection';
import { exclusionAt } from './geminiAppBlocks';
import { testRange, textsUnder } from './testRange';
import type { SiteAdapter } from './types';

const site = vi.hoisted(() => ({ adapter: null as unknown }));
vi.mock('@/sites', () => ({ requireAdapter: () => site.adapter }));

let readFocalAtClick: typeof import('../content/readFocal').readFocalAtClick;
let whyNotExplainable: typeof import('../content/readFocal').whyNotExplainable;

beforeEach(async () => {
  vi.resetModules(); // the Gemini app and ChatGPT number turns in module state, per page load
  ({ readFocalAtClick, whyNotExplainable } = await import('../content/readFocal'));
});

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
/** The message the click finds for `r` (readFocal: the adjusted range's start), or null when it is refused. */
const messageAtStart = (r: Range) => {
  const a = site.adapter as Required<SiteAdapter>;
  return a.getMessageForNode(a.adjustSelection(r).startContainer);
};
const collapse = (s: string) => s.replace(/\s+/g, ' ').trim();
const before = (a: Node, b: Node) => comparePoints(a, 0, b, 0) < 0;

/**
 * What the click reads for `r`, next to what it reads for `words` alone (the readable part of `r`): the
 * same highlight, quote and <paragraph>, from the same message.
 */
function expectSameAsWords(r: Range, words: Range): void {
  const a = site.adapter as Required<SiteAdapter>;
  const focal = readFocalAtClick(r, r.toString());
  expect(focal, 'the selection is explained, not refused').not.toBeNull();
  const alone = readFocalAtClick(words, words.toString())!;
  expect(alone).not.toBeNull();
  expect(focal!.message.id).toBe(alone.message.id);
  expect(collapse(focal!.raw.highlight)).toBe(collapse(alone.raw.highlight));
  expect(collapse(focal!.quote)).toBe(collapse(alone.quote));
  expect(focal!.raw.paragraph).toBe(alone.raw.paragraph);
  expect(focal!.raw.paragraph).toBe(a.getParagraphAround(words));
}

// ---------------------------------------------------------------------------------------------
// The Gemini app

const GEMINI_ANSWER = 'model-response, section[data-test-id="model-response"]';
const SCROLLER = (inner: string) => `<infinite-scroller data-test-id="chat-history-container" class="chat-history">${inner}</infinite-scroller>`;
function geminiFixture(name: string): string {
  const html = read(`gemini-app-${name}.html`);
  if (name.startsWith('2026-12')) return html;
  return html.includes('<infinite-scroller') ? SCROLLER('') + html : SCROLLER('') + SCROLLER(html);
}
const GEMINI_CHAT: Record<string, string> = {
  '2026-12-ran-code': '9124dafd6e5f4c2f',
  '2026-12-ran-code-open': '9124dafd6e5f4c2f',
  'ran-code': 'e825bbef27c49add',
  math: '969d0dd5cf08db09',
  sources: '3e3edf7e18a12756',
  prose: 'f4c5c9a26a0dfa86',
  'image-gen': '07640dc5926f09f2',
  code: '7a6fef3f59a9e585',
};

/** Readable text nodes (not inside any exclusion) of `root`. */
const readableIn = (root: Element) => textsUnder(root).filter((t) => !exclusionAt(t, null) && !t.parentElement!.closest('[data-math]'));

interface GeminiCase {
  fixture: string;
  /** Finds the excluded part on the page. */
  part: (doc: Document) => Element;
  reason: RegExp;
}

const ranRule = (doc: Document) =>
  doc.querySelector('[data-testid="ice-code-block"]') ?? Array.from(doc.querySelectorAll('code-block')).find((cb) => cb.querySelector('.code-result-divider'))!;
const RAN = /code the model ran/;
const GEMINI_CASES: GeminiCase[] = [
  { fixture: '2026-12-ran-code', part: ranRule, reason: RAN },
  { fixture: '2026-12-ran-code-open', part: ranRule, reason: RAN },
  { fixture: 'ran-code', part: ranRule, reason: RAN },
  { fixture: 'math', part: ranRule, reason: RAN },
  { fixture: 'sources', part: (d) => d.querySelector('card')!, reason: /interactive card/ },
  { fixture: 'prose', part: (d) => d.querySelector('single-image')!, reason: /Images and their captions/ },
  { fixture: 'image-gen', part: (d) => d.querySelector('generated-image')!, reason: /Images and their captions/ },
  {
    // Empty in every fixture (no "Show thinking" on the user's Gemini app): synthetic text in a real turn's
    // panel, as geminiApp.test.ts does for its reason.
    fixture: 'code',
    part: (d) => {
      const panel = d.querySelector('thinking-overlay')!;
      panel.innerHTML = '<p>Thinking about this.</p>';
      return panel;
    },
    reason: /model's thinking/,
  },
];

/** The part, its answer, and readable text right after and right before it (a paragraph is put there when the fixture has none). */
function geminiCase(c: GeminiCase) {
  const doc = loadDom(geminiFixture(c.fixture), `/app/${GEMINI_CHAT[c.fixture]}`);
  const part = c.part(doc);
  const answer = part.closest(GEMINI_ANSWER)!;
  const inside = textsUnder(part);
  expect(inside.length, 'the part holds text').toBeGreaterThan(0);
  let after = readableIn(answer).find((t) => !part.contains(t) && before(part, t) && t.data.trim().length > 3);
  if (!after) {
    const p = doc.createElement('p');
    p.textContent = 'Words after the part.';
    part.after(p);
    after = p.firstChild as Text;
  }
  let prior = readableIn(answer)
    .filter((t) => !part.contains(t) && before(t, part) && t.data.trim().length > 3)
    .at(-1);
  if (!prior) {
    const p = doc.createElement('p');
    p.textContent = 'Words before the part.';
    part.before(p);
    prior = p.firstChild as Text;
  }
  return { doc, part, inside, after, prior };
}

describe('the Gemini app: a selection from an excluded part into readable text is explained', () => {
  it.each(GEMINI_CASES)('$fixture: from inside the part into the words after it: those words, as if only they were selected', async (c) => {
    await use('gemini-app');
    const { inside, after } = geminiCase(c);
    const n = Math.min(after.data.length, Math.max(after.data.search(/\S/) + 12, 12));
    const r = testRange(inside[0]!, 0, after, n);
    expect(messageAtStart(r), 'the click now finds a message (it was refused)').not.toBeNull();
    const words = testRange(after, after.data.search(/\S/), after, n);
    expectSameAsWords(r, words);
  });

  it.each(GEMINI_CASES)('$fixture: the mirror, from the words before the part into it', async (c) => {
    await use('gemini-app');
    const { inside, prior } = geminiCase(c);
    const last = inside.at(-1)!;
    const from = Math.max(0, prior.data.trimEnd().length - 10);
    const r = testRange(prior, from, last, last.data.length);
    const words = testRange(prior, from, prior, prior.data.trimEnd().length);
    expectSameAsWords(r, words);
  });

  it.each(GEMINI_CASES)('$fixture: a selection wholly inside the part still gets its reason', async (c) => {
    await use('gemini-app');
    const { inside } = geminiCase(c);
    const last = inside.at(-1)!;
    const r = testRange(inside[0]!, 0, last, last.data.length);
    expect(readFocalAtClick(r, r.toString())).toBeNull();
    expect(whyNotExplainable(r)).toMatch(c.reason);
  });

  it('the live case (both ran-code captures): "Show code" into the next paragraph, highlight the paragraph words only, <paragraph> that paragraph', async () => {
    for (const fixture of ['2026-12-ran-code', '2026-12-ran-code-open']) {
      const a = await use('gemini-app');
      const { part, after } = geminiCase(GEMINI_CASES.find((c) => c.fixture === fixture)!);
      const toggle = textsUnder(part.querySelector('[data-testid="toggle-code-button"]')!)[0]!;
      expect(toggle.data).toMatch(/Show code|Hide code/);
      const r = testRange(toggle, 0, after, 20);
      const focal = readFocalAtClick(r, r.toString());
      expect(focal).not.toBeNull();
      expect(focal!.raw.highlight).toBe(after.data.slice(0, 20).trim());
      expect(focal!.raw.highlight).toMatch(/^In a right triangle/);
      expect(focal!.quote).toBe(focal!.raw.highlight);
      expect(focal!.raw.paragraph).not.toMatch(/Show code|Hide code|import math/);
      expect(focal!.raw.paragraph).toBe(a.getParagraphAround(testRange(after, 0, after, 1)));
      expect(focal!.message.role).toBe('assistant');
    }
  });

  it('parts with no reason of their own (the question expand toggle, a code label): the words around them are explained too', async () => {
    const a = await use('gemini-app');
    const doc = loadDom(geminiFixture('2026-12-ran-code'), `/app/${GEMINI_CHAT['2026-12-ran-code']}`);
    // The Expand arrow under the question, then the question's own text before it.
    const toggle = doc.querySelector('[data-testid="user-prompt-collapse-toggle"]')!;
    const question = toggle.closest('section[data-test-id="user-query"]')!;
    const line = readableIn(question).filter((t) => before(t, toggle)).at(-1)!;
    const arrow = textsUnder(toggle).at(-1)!;
    const mirror = testRange(line, 0, arrow, arrow.data.length);
    expectSameAsWords(mirror, testRange(line, 0, line, line.data.length));
    // An ordinary code block's label ("Python") into its code.
    const ordinary = Array.from(doc.querySelectorAll('[data-testid="code-block"]')).find((cb) => !cb.closest('[data-testid="ice-code-block"]'))!;
    const label = textsUnder(ordinary.querySelector('[data-suppress-highlight-to-ask]')!)[0]!;
    const code = textsUnder(ordinary.querySelector('pre')!)[0]!;
    const r = testRange(label, 0, code, Math.min(8, code.data.length));
    const focal = readFocalAtClick(r, r.toString());
    expect(focal).not.toBeNull();
    expect(focal!.raw.paragraph).toBe(a.getParagraphAround(testRange(code, 0, code, 1)));
    // No label text in what is sent or shown: the label ("Python") and its buttons' icon names.
    const labelText = /Python|Code output|content_copy|arrow_circle_down/;
    expect(ordinary.querySelector('[data-suppress-highlight-to-ask]')!.textContent).toMatch(/Python/);
    for (const out of [focal!.raw.highlight, focal!.quote, focal!.raw.paragraph]) expect(out).not.toMatch(labelText);
    expect(focal!.raw.highlight.trim()).toBe(code.data.slice(0, 8).trim());
    // Wholly inside the label: the general reason, as before.
    expect(whyNotExplainable(testRange(label, 0, label, label.data.length))).toMatch(/around the answer/);
  });

  it('adjustSelection never changes the range it is given', async () => {
    const a = await use('gemini-app');
    const { inside, after } = geminiCase(GEMINI_CASES[0]!);
    const r = testRange(inside[0]!, 0, after, 5);
    const bounds = [r.startContainer, r.startOffset, r.endContainer, r.endOffset];
    const adjusted = a.adjustSelection(r);
    expect(adjusted).not.toBe(r);
    expect([r.startContainer, r.startOffset, r.endContainer, r.endOffset]).toEqual(bounds);
  });
});

// ---------------------------------------------------------------------------------------------
// ChatGPT: the interactive learning widget's live part (widgetPartAt 'unread') had the same start-node
// problem (getMessageForNode refused it).

describe('ChatGPT: a selection from the widget\'s live part into readable text is explained', () => {
  const html = read('chatgpt-code-math-table.html');
  const path = '/c/6b17db6d-5608-83e8-b1ce-e12641164693';
  const WIDGET = '[data-client-defined-widget="learning_block"]';
  const REASON = /interactive widget/;

  function widgetCase() {
    const doc = loadDom(html, path);
    const widget = doc.querySelector(WIDGET)!;
    const caption = textsUnder(widget.querySelector('[data-learning-block-caption-line]')!)[0]!;
    const live = textsUnder(widget).filter((t) => t.parentElement!.closest('[data-learning-block-caption-line], [data-input-selector-group]'));
    let n: Element = widget;
    while (!n.nextElementSibling) n = n.parentElement!;
    const where = textsUnder(n.nextElementSibling!)[0]!;
    expect(where.data).toMatch(/^Where:/);
    const prior = textsUnder(widget.previousElementSibling!).filter((t) => t.data.trim().length > 10).at(-1)!;
    expect(prior.data).toMatch(/quadratic formula$/); // the ':' after it is a text node of its own
    return { doc, widget, caption, live, where, prior };
  }

  it('from a caption line into "Where:" after the widget: "Where:", as if only it were selected', async () => {
    await use('chatgpt');
    const { caption, where } = widgetCase();
    const r = testRange(caption, 0, where, 6);
    expect(messageAtStart(r), 'the click now finds a message (it was refused)').not.toBeNull();
    expectSameAsWords(r, testRange(where, 0, where, 6));
  });

  it('the mirror: from the sentence before the widget into its live part', async () => {
    await use('chatgpt');
    const { live, prior } = widgetCase();
    const last = live.at(-1)!;
    const from = prior.data.length - 17; // "quadratic formula"
    const r = testRange(prior, from, last, last.data.length);
    // The widget's own formula (read) lies between: it is part of the words that remain.
    const focal = readFocalAtClick(r, r.toString());
    expect(focal).not.toBeNull();
    expect(focal!.raw.highlight).toMatch(/^quadratic formula:/);
    // No live-part text (caption values, slider labels, the feedback button) in the highlight, the quote
    // or the <paragraph>; the trimmed end lands on the widget's own formula, so the <paragraph> is a
    // multi-block cleaned text: the sentence, then that formula.
    const liveText = /Positive discriminant|Give feedback|b\^2-4ac=1>0|x_1=1|x_2=2/;
    expect(live.map((t) => t.data).join(' ')).toMatch(/Positive discriminant/);
    for (const out of [focal!.raw.highlight, focal!.quote, focal!.raw.paragraph]) expect(out).not.toMatch(liveText);
    expect(focal!.raw.paragraph).toMatch(/^quadratic formula:\n\$/);
  });

  it('wholly inside the live part: the widget reason, as before', async () => {
    await use('chatgpt');
    const { live } = widgetCase();
    const last = live.at(-1)!;
    const r = testRange(live[0]!, 0, last, last.data.length);
    expect(readFocalAtClick(r, r.toString())).toBeNull();
    expect(whyNotExplainable(r)).toMatch(REASON);
  });
});

// ---------------------------------------------------------------------------------------------
// claude.ai: a source chip or a tool row had the same problem when characters of it were selected (only a
// zero-width overlap was moved, v12 Task 0b fix 2).

describe('claude.ai: a selection from a source chip or a tool row into the answer is explained', () => {
  const ANSWER = '[data-cds="AssistantMessage"]';
  const PROSE = '[data-cds="Prose"]';
  const row = (doc: Document, i: number) => doc.querySelector<HTMLElement>(`[data-testid="transcript-row"][data-index="${i}"]`)!;
  const CHIP_REASON = "This is a source link, not part of Claude's answer, so I don't explain it.";
  const TOOL_REASON = "This is one of Claude's tool steps, not part of its answer, so I don't explain it.";

  it('a source chip with characters selected, into the next paragraph: that paragraph\'s words', async () => {
    await use('claude');
    const doc = loadDom(read('claude-tool-use-2.html'), '/chat/x');
    const chip = row(doc, 1).querySelector('[data-citations]')!;
    const domain = textsUnder(chip).find((t) => t.data === 'sciencedaily.com')!;
    const next = chip.closest('p')!.nextElementSibling!;
    const words = textsUnder(next).find((t) => t.data.trim().length > 12)!;
    const r = testRange(domain, 0, words, 10);
    expect(messageAtStart(r), 'the click now finds a message (it was refused)').not.toBeNull();
    const focal = readFocalAtClick(r, r.toString())!;
    expect(focal).not.toBeNull();
    expect(focal.raw.highlight).not.toContain('sciencedaily');
    expect(focal.raw.paragraph).not.toContain('sciencedaily');
    expect(collapse(focal.raw.highlight)).toBe(collapse(words.data.slice(0, 10)));
    // Wholly inside the chip: its reason.
    const inChip = testRange(domain, 0, domain, domain.data.length);
    expect(readFocalAtClick(inChip, 'sciencedaily.com')).toBeNull();
    expect(whyNotExplainable(inChip)).toBe(CHIP_REASON);
  });

  it('a tool row\'s title, from its first character, into the answer body: the body\'s words', async () => {
    await use('claude');
    const doc = loadDom(read('claude-tool-use.html'), '/chat/x');
    const answer = row(doc, 1).querySelector(ANSWER)!;
    const status = answer.querySelector('[data-testid="TurnStatus"]')!;
    const title = textsUnder(status)[0]!;
    const body = Array.from(answer.querySelectorAll(PROSE)).find((b) => !b.closest('[data-testid="TurnStatus"]'))!;
    const words = textsUnder(body).find((t) => t.data.trim().length > 12)!;
    const r = testRange(title, 0, words, 10);
    expect(messageAtStart(r), 'the click now finds a message (it was refused)').not.toBeNull();
    expectSameAsWords(r, testRange(words, 0, words, 10));
    const inRow = testRange(title, 0, title, title.data.length);
    expect(readFocalAtClick(inRow, title.data)).toBeNull();
    expect(whyNotExplainable(inRow)).toBe(TOOL_REASON);
  });

  it('the mirror: from the answer body into a tool row\'s title, characters of it selected', async () => {
    await use('claude');
    const doc = loadDom(read('claude-tool-use.html'), '/chat/x');
    const answer = row(doc, 1).querySelector(ANSWER)!;
    const second = Array.from(answer.querySelectorAll('[data-testid="TurnStatus"]'))[1]!;
    const title = textsUnder(second)[0]!;
    const body = Array.from(answer.querySelectorAll(PROSE)).find((b) => !b.closest('[data-testid="TurnStatus"]') && before(b, second))!;
    const words = textsUnder(body).filter((t) => t.data.trim().length > 12).at(-1)!;
    const from = words.data.trimEnd().length - 10;
    const r = testRange(words, from, title, title.data.length);
    expectSameAsWords(r, testRange(words, from, words, words.data.trimEnd().length));
  });
});

// ---------------------------------------------------------------------------------------------
// Fix round 1 (review Minors 2 and 4): shapes that changed from a refusal to an explanation.

/**
 * A selection from an excluded part at the end of one message into the next message: explained from the
 * message the first readable text is in (the next one), with the same highlight, quote and <paragraph> as
 * selecting only those words, and no excluded text in the highlight, the quote, the <paragraph> or the
 * message text sent.
 */
function expectCrossMessage(r: Range, words: Range, from: { id: string }, excluded: RegExp): void {
  const focal = readFocalAtClick(r, r.toString());
  expect(focal, 'explained, not refused').not.toBeNull();
  const alone = readFocalAtClick(words, words.toString())!;
  expect(focal!.message.id).toBe(alone.message.id);
  expect(focal!.message.id).not.toBe(from.id); // the next message, not the one the drag started in
  expect(focal!.message.role).toBe('user');
  expect(focal!.raw.source.id).toBe(alone.message.id);
  expect(collapse(focal!.raw.highlight)).toBe(collapse(alone.raw.highlight));
  expect(collapse(focal!.quote)).toBe(collapse(alone.quote));
  expect(focal!.raw.paragraph).toBe(alone.raw.paragraph);
  for (const out of [focal!.raw.highlight, focal!.quote, focal!.raw.paragraph, focal!.raw.source.text]) expect(out).not.toMatch(excluded);
}

describe('a selection from an excluded part at the end of one message into the next message (Minor 2)', () => {
  const CONTENT = '/app/094cb6d8f56722b5';
  const QUESTION_SEL = 'section[data-test-id="user-query"]';
  const ANSWER_SEL = 'section[data-test-id="model-response"]';
  /** The first readable words of question `i` (0-based) of the 2026-12 content capture. */
  const questionWords = (doc: Document, i: number) => {
    const q = Array.from(doc.querySelectorAll(QUESTION_SEL))[i]!;
    const t = readableIn(q).find((x) => x.data.trim().length > 8)!;
    return { t, words: testRange(t, 0, t, 12) };
  };

  it('the Gemini app: from answer 1\'s action bar (its icon names) into question 2 (gemini-app-2026-12-content.html)', async () => {
    const a = await use('gemini-app');
    const doc = loadDom(read('gemini-app-2026-12-content.html'), CONTENT);
    const answer = Array.from(doc.querySelectorAll(ANSWER_SEL))[0]!;
    const bar = answer.querySelector('[data-testid="chat-response-action-bar"]')!;
    const icon = textsUnder(bar)[0]!;
    expect(icon.data).toMatch(/^[a-z_]+$/); // an icon name ("thumb_up")
    const { t, words } = questionWords(doc, 1);
    const from = a.getMessageForNode(readableIn(answer)[0]!)!;
    expectCrossMessage(testRange(icon, 0, t, 12), words, from, /thumb_up|thumb_down|content_copy|more_vert|refresh/);
  });

  it('the Gemini app: from code the model ran at the end of answer 1 into question 2 (the ran block of 2026-12-ran-code put at the end of the content capture\'s first answer)', async () => {
    const a = await use('gemini-app');
    // No capture has ran code followed by another turn: the ran block of one 2026-12 capture is put at the
    // end of the first answer body of another, same layout.
    const ran = loadDom(read('gemini-app-2026-12-ran-code.html'), '/app/x').querySelector('[data-testid="ice-code-block"]')!.outerHTML;
    const doc = loadDom(read('gemini-app-2026-12-content.html'), CONTENT);
    const answer = Array.from(doc.querySelectorAll(ANSWER_SEL))[0]!;
    answer.querySelector('[data-model-response-turn-id]')!.insertAdjacentHTML('beforeend', ran);
    const block = answer.querySelector('[data-testid="ice-code-block"]')!;
    const toggle = textsUnder(block.querySelector('[data-testid="toggle-code-button"]')!)[0]!;
    const { t, words } = questionWords(doc, 1);
    const from = a.getMessageForNode(readableIn(answer)[0]!)!;
    expect(from.role).toBe('assistant');
    expect(a.getMessageContent(from.element)).not.toMatch(/Show code|import math/); // still left out of its answer
    expectCrossMessage(testRange(toggle, 0, t, 12), words, from, /Show code|import math|Code output|thumb_up|content_copy/);
    // Wholly inside the ran block: the ran-code reason, as before.
    const last = textsUnder(block).at(-1)!;
    expect(whyNotExplainable(testRange(toggle, 0, last, last.data.length))).toMatch(RAN);
  });

  /** claude-conversation-2026-12.html: the time in answer 1's action bar, and question 2's visible text. */
  function claudeCase(a: Required<SiteAdapter>) {
    const doc = loadDom(read('claude-conversation-2026-12.html'), '/chat/x');
    const row = (i: number) => doc.querySelector(`[data-testid="transcript-row"][data-index="${i}"]`)!;
    const bar = row(1).querySelector('[data-testid="message-actions"]')!;
    const time = textsUnder(bar).find((x) => /ago|now/.test(x.data))!;
    // The question's visible text: before it sits a hidden "You said: …" summary for screen readers (.sr-only).
    const q = textsUnder(row(2)).find((x) => x.data.trim().length > 8 && !x.parentElement!.closest('.sr-only'))!;
    expect(q.data).toBe('make one in java');
    const from = a.getMessageForNode(textsUnder(row(1).querySelector('[data-cds="Prose"]')!)[0]!)!;
    expect(from.id).toBe('1');
    return { r: testRange(time, 0, q, 12), words: testRange(q, 0, q, 12), from };
  }

  it('claude.ai: from answer 1\'s action bar (its time) into question 2: question 2 is explained, with no action-bar text (claude-conversation-2026-12.html)', async () => {
    const a = await use('claude');
    const { r, words, from } = claudeCase(a);
    const focal = readFocalAtClick(r, r.toString());
    expect(focal, 'explained, not refused').not.toBeNull();
    const alone = readFocalAtClick(words, words.toString())!;
    expect(focal!.message.id).toBe('2');
    expect(focal!.message.id).toBe(alone.message.id);
    expect(focal!.message.id).not.toBe(from.id);
    expect(focal!.message.role).toBe('user');
    expect(focal!.raw.paragraph).toBe(alone.raw.paragraph);
    expect(focal!.raw.source.text).toBe(alone.raw.source.text);
    for (const out of [focal!.raw.highlight, focal!.quote, focal!.raw.paragraph, focal!.raw.source.text]) expect(out).not.toMatch(/ago|just now/);
  });

  // Found by this round's test (fix round 1), fixed in fix round 2: the user row's hidden "You said: …"
  // summary (outside the question text the reader reads) was in the highlight of any drag that crossed into a
  // question from above ("You said: make one in java make one in"). It is a named question-row exclusion now
  // (claudeExclusions.ts, CLAUDE_QUESTION_EXCLUSIONS; more shapes in questionChromeSelection.test.ts).
  it('claude.ai: that highlight and quote are only the question words (no hidden "You said: …" summary)', async () => {
    const a = await use('claude');
    const { r, words } = claudeCase(a);
    const focal = readFocalAtClick(r, r.toString())!;
    const alone = readFocalAtClick(words, words.toString())!;
    expect(collapse(focal.raw.highlight)).toBe(collapse(alone.raw.highlight));
    expect(collapse(focal.quote)).toBe(collapse(alone.quote));
    for (const out of [focal.raw.highlight, focal.quote, focal.raw.paragraph, focal.raw.source.text]) expect(out).not.toMatch(/You said/);
  });

  // ChatGPT: the widget's live part is the only part a click is refused for, and in its one capture
  // (chatgpt-code-math-table.html) the widget sits in the middle of an answer, so this shape does not exist
  // there without rebuilding the page.
});

describe('the Gemini app: a drag that starts on a drawn list number (Minor 4)', () => {
  it('"1." of the content capture\'s numbered list, into its item: explained from the item, as the reader writes it', async () => {
    const a = await use('gemini-app');
    const doc = loadDom(read('gemini-app-2026-12-content.html'), '/app/094cb6d8f56722b5');
    const marker = Array.from(doc.querySelectorAll('li > [data-hide-from-message-actions]')).find((m) => m.textContent!.trim() === '1.')!;
    const item = marker.parentElement!;
    const number = textsUnder(marker)[0]!;
    const text = readableIn(item)[0]!;
    expect(text.data).toMatch(/^Push the shifter/);
    const r = testRange(number, 0, text, 8);
    expect(a.getMessageForNode(r.startContainer), 'a start on the marker alone is refused').toBeNull();
    expect(messageAtStart(r), 'the click now finds the answer').not.toBeNull();
    const focal = readFocalAtClick(r, r.toString())!;
    expect(focal).not.toBeNull();
    expect(focal.message.role).toBe('assistant');
    // One block, nothing the cleaning drops (the reader writes a number there too), so the highlight is
    // the browser's own selection text, as for any selection inside one block.
    expect(focal.raw.highlight).toBe(r.toString());
    expect(focal.raw.paragraph).toBe(a.getParagraphAround(testRange(text, 0, text, 1)));
    // Wholly on the marker: the general reason, as before.
    expect(whyNotExplainable(testRange(number, 0, number, number.data.length))).toMatch(/around the answer/);
  });
});
