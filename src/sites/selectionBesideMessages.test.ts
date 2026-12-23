// v12 spacer fix (live, ChatGPT, 2026-12-24): a drag that starts in the strip just above an answer's first
// heading was refused. The selection's anchor was an EMPTY div at the top of the answer's half of the turn,
// below the question bubble (a spacer), offset 0; the Explain button showed, and the click said "I can't read
// this part of the chat (an unfamiliar message layout)". The same words selected from the heading itself were
// explained. The click asks the site about the selection's START, and that start lay inside the turn but
// outside both the question bubble and the answer, where getMessageForNode finds no message.
//
// The ruling (v12 Task 15c): a selection that starts or ends in a part we do not read is explained from its
// readable words; a reason is given only when nothing readable is left. So a start (or end) inside a turn,
// beside its messages, on no text of its own (a spacer, the gap between the question and the answer, the
// turn's hidden role heading), moves to the first (last) readable text, and the click reads exactly what it
// reads for a selection starting (ending) there. Never keyed on the spacer's class (generated styling).
//
// claude.ai and the Gemini app are checked for the same shape at the end of the file.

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
  vi.resetModules(); // ChatGPT and the Gemini app number turns in module state, per page load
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
const indexIn = (node: Node) => Array.from(node.parentNode!.childNodes).indexOf(node as ChildNode);
const before = (a: Node, b: Node) => comparePoints(a, 0, b, 0) < 0;
/** The browser's selection text, as the content script passes it (trimmed). */
const textOf = (r: Range) => r.toString().trim();

/**
 * What the click reads for `r` is EXACTLY what it reads for `control` (the same words, selected from the
 * readable text itself): the same message, highlight, quote and <paragraph>, not just after collapsing.
 */
function expectSameAsControl(r: Range, control: Range) {
  const focal = readFocalAtClick(r, textOf(r));
  expect(focal, 'the selection is explained, not refused').not.toBeNull();
  const alone = readFocalAtClick(control, textOf(control));
  expect(alone, 'the control is explained').not.toBeNull();
  expect(focal!.message.id).toBe(alone!.message.id);
  expect(focal!.message.role).toBe(alone!.message.role);
  expect(focal!.raw.highlight).toBe(alone!.raw.highlight);
  expect(focal!.quote).toBe(alone!.quote);
  expect(focal!.raw.paragraph).toBe(alone!.raw.paragraph);
  expect(focal!.raw.source.text).toBe(alone!.raw.source.text);
  return focal!;
}

// ---------------------------------------------------------------------------------------------
// ChatGPT

const TURN = '[data-turn-key]';
const BUBBLE = '[data-user-message-bubble]';
const ANSWER = '[data-markdown-text-style="assistant-message"]';
const UNFAMILIAR = /unfamiliar message layout/;
const MATH_TABLE = { file: 'chatgpt-code-math-table.html', path: '/c/6b17db6d-5608-83e8-b1ce-e12641164693' };

/** The turn's child (at any depth) that holds the answer and is a sibling of the question's: the answer's half of the turn. */
function answerHalf(answer: Element): Element {
  let half = answer;
  while (!half.parentElement!.querySelector(BUBBLE)) half = half.parentElement!;
  return half;
}

/**
 * chatgpt-code-math-table.html (the newest answer layout, and its answer starts as the live one did: a
 * heading, "1. Quadratic Formula", then a paragraph), with an empty spacer put at the top of the answer's
 * half of the turn, below the question bubble. INSERTED: no capture has this spacer; it was seen live on
 * 2026-12-24 (`div.w-full.shrink-0.h-4`, empty). Its classes are styling, and nothing keys on them.
 */
function spacerCase() {
  const doc = loadDom(read(MATH_TABLE.file), MATH_TABLE.path);
  const answer = doc.querySelector(ANSWER)!;
  const half = answerHalf(answer);
  half.insertAdjacentHTML('afterbegin', '<div class="w-full shrink-0 h-4"></div>');
  const spacer = half.firstElementChild!;
  const heading = answer.querySelector('h2')!;
  const headingText = textsUnder(heading)[0]!;
  expect(heading.textContent).toBe('1. Quadratic Formula');
  const paragraph = heading.nextElementSibling!;
  expect(paragraph.tagName).toBe('P');
  const words = textsUnder(paragraph)[0]!;
  expect(words.data).toMatch(/^A quadratic equation/);
  const roleHeading = Array.from(half.querySelectorAll('h4')).find((h) => !h.closest(ANSWER))!;
  expect(roleHeading.textContent).toMatch(/^ChatGPT said:/);
  return { doc, answer, half, spacer, headingText, words, roleHeading };
}

describe('ChatGPT: a drag that starts beside the messages of a turn, on no text, is explained from the words it reaches', () => {
  it('the live case: from the empty spacer above the answer (offset 0) across the heading into the paragraph: exactly as if started on the heading', async () => {
    const a = await use('chatgpt');
    const { spacer, headingText, words } = spacerCase();
    const r = testRange(spacer, 0, words, 11);
    expect(a.getMessageForNode(r.startContainer), 'the spacer itself is in no message').toBeNull();
    const focal = expectSameAsControl(r, testRange(headingText, 0, words, 11));
    expect(focal.message.role).toBe('assistant');
    expect(focal.raw.highlight).toBe('1. Quadratic Formula\nA quadratic');
    expect(focal.raw.paragraph).toBe('1. Quadratic Formula\nA quadratic');
  });

  it('from the spacer into the heading only (one block): exactly as if started on the heading', async () => {
    await use('chatgpt');
    const { spacer, headingText } = spacerCase();
    expectSameAsControl(testRange(spacer, 0, headingText, 12), testRange(headingText, 0, headingText, 12));
  });

  it('from the empty agent-turn-start marker at the top of the answer (real, in the capture), into the heading', async () => {
    await use('chatgpt');
    const { half, headingText, words } = spacerCase();
    const marker = half.querySelector('[data-chatgpt-agent-turn-start]')!;
    expect(marker.textContent).toBe('');
    expectSameAsControl(testRange(marker, 0, words, 11), testRange(headingText, 0, words, 11));
  });

  it('from the gap between the question and the answer (a point in the turn, between the two halves)', async () => {
    await use('chatgpt');
    const { half, headingText, words } = spacerCase();
    const gap = testRange(half.parentNode!, indexIn(half), words, 11);
    expectSameAsControl(gap, testRange(headingText, 0, words, 11));
  });

  it('from the turn\'s hidden role heading ("ChatGPT said:"), characters of it selected: exactly as if started on the heading, none of its text', async () => {
    await use('chatgpt');
    const { roleHeading, headingText, words } = spacerCase();
    const said = textsUnder(roleHeading)[0]!;
    const focal = expectSameAsControl(testRange(said, 0, words, 11), testRange(headingText, 0, words, 11));
    for (const out of [focal.raw.highlight, focal.quote, focal.raw.paragraph]) expect(out).not.toMatch(/ChatGPT said|^ChatGPT/);
  });

  it('the mirror: from the answer\'s last words into the empty span under the answer (real, in the capture)', async () => {
    await use('chatgpt');
    const { answer, half } = spacerCase();
    let below = half.parentElement!.nextElementSibling!;
    expect(below.tagName).toBe('SPAN');
    expect(below.textContent).toBe('');
    expect(below.closest(TURN)).not.toBeNull();
    const last = Array.from(answer.querySelectorAll('p')).filter((p) => !p.querySelector('.katex') && p.textContent!.trim().length > 20).at(-1)!;
    const t = textsUnder(last).at(-1)!;
    const from = Math.max(0, t.data.length - 12);
    expectSameAsControl(testRange(t, from, below, 0), testRange(t, from, t, t.data.length));
    // And from the paragraph into the action bar under the answer (empty buttons only).
    below = below.nextElementSibling!;
    expect(below.textContent!.trim()).toBe('');
    expectSameAsControl(testRange(t, from, below, below.childNodes.length), testRange(t, from, t, t.data.length));
  });

  it('a selection wholly beside the messages (in the spacer, or on the role heading): not explained, today\'s reason', async () => {
    await use('chatgpt');
    const { spacer, roleHeading } = spacerCase();
    const inSpacer = testRange(spacer, 0, spacer, 0);
    expect(readFocalAtClick(inSpacer, '')).toBeNull();
    expect(whyNotExplainable(inSpacer)).toMatch(UNFAMILIAR);
    const said = textsUnder(roleHeading)[0]!;
    const onHeading = testRange(said, 0, said, said.data.length);
    expect(readFocalAtClick(onHeading, said.data)).toBeNull();
    expect(whyNotExplainable(onHeading)).toMatch(UNFAMILIAR);
  });

  it('text beside the messages that the reader does not know is never skipped: a drag from it, or across it, keeps the unfamiliar-layout reason', async () => {
    // Text in a turn outside both the bubble and the answer, that no rule leaves out, may be an answer in a
    // layout we have not seen (v8, B5): such a drag is refused, so the reason and its console log still show it.
    await use('chatgpt');
    const { spacer, words } = spacerCase();
    spacer.insertAdjacentHTML('afterend', '<div><p>Words of an unknown answer layout</p></div>');
    const unknown = textsUnder(spacer.nextElementSibling!)[0]!;
    for (const r of [testRange(unknown, 0, words, 11), testRange(spacer, 0, words, 11)]) {
      expect(readFocalAtClick(r, textOf(r))).toBeNull();
      expect(whyNotExplainable(r)).toMatch(UNFAMILIAR);
    }
  });

  it('a selection that starts on text in a message is unchanged (the adjustment returns the range itself)', async () => {
    const a = await use('chatgpt');
    const { headingText, words } = spacerCase();
    const r = testRange(headingText, 0, words, 11);
    expect(a.adjustSelection(r)).toBe(r);
  });

  it('the turn\'s timestamp (chatgpt-citations.html, a separator with text) into the question: the question\'s words only', async () => {
    await use('chatgpt');
    const doc = loadDom(read('chatgpt-citations.html'), '/c/6b144b75-c254-83ec-b650-d8e87847e6da');
    const time = doc.querySelector(`${TURN} [role="separator"] time`)!;
    const clock = textsUnder(time).find((t) => /\d:\d\d/.test(t.data))!;
    const q = textsUnder(doc.querySelector(BUBBLE)!)[0]!;
    const n = Math.min(10, q.data.length);
    const focal = expectSameAsControl(testRange(clock, 0, q, n), testRange(q, 0, q, n));
    expect(focal.message.role).toBe('user');
    for (const out of [focal.raw.highlight, focal.quote, focal.raw.paragraph]) expect(out).not.toMatch(/PM|Saturday|You said/);
  });

  it('from under answer 1 (its empty action bar) into question 2 (chatgpt-conversation.html): question 2, as its words alone', async () => {
    const a = await use('chatgpt');
    const doc = loadDom(read('chatgpt-conversation.html'), '/c/6acf73f9-4a00-83e8-9c29-2b25edf40e55');
    const turns = Array.from(doc.querySelectorAll(TURN)).filter((t) => !t.parentElement!.closest(TURN));
    const answer1 = turns[0]!.querySelector(ANSWER)!;
    const bar = answerHalf(answer1).parentElement!.nextElementSibling!;
    expect(bar.textContent!.trim()).toBe('');
    expect(bar.closest(TURN)).toBe(turns[0]);
    const q = textsUnder(turns[1]!.querySelector(BUBBLE)!)[0]!;
    const focal = expectSameAsControl(testRange(bar, 0, q, 5), testRange(q, 0, q, 5));
    expect(focal.message.role).toBe('user');
    expect(focal.message.id).not.toBe(a.getMessageForNode(textsUnder(answer1)[0]!)!.id);
  });

  // Fix round 1 (review Minor 1): a move that skipped leave-out text (the timestamp, the role heading) into
  // words in ONE block of a question gave the cleaned text, whose whitespace runs are one space, so a
  // multi-line question lost its line break. No capture has a multi-line question: a "\n" is INSERTED into
  // the bubble's text (chatgpt-citations.html), as a question typed on two lines holds it.
  it('from the timestamp, and from the role heading, into the second line of a two-line question: exactly as if started on the question', async () => {
    await use('chatgpt');
    const doc = loadDom(read('chatgpt-citations.html'), '/c/6b144b75-c254-83ec-b650-d8e87847e6da');
    const q = textsUnder(doc.querySelector(BUBBLE)!)[0]!;
    expect(q.data).toMatch(/altitude\? Cite a source\.$/);
    q.data = q.data.replace('altitude? Cite', 'altitude?\nCite');
    const end = q.data.indexOf('Cite a') + 6;
    const clock = textsUnder(doc.querySelector(`${TURN} [role="separator"] time`)!).find((t) => /\d:\d\d/.test(t.data))!;
    const said = textsUnder(Array.from(doc.querySelectorAll(`${TURN} h4`)).find((h) => !h.closest(ANSWER))!)[0]!;
    expect(said.data).toMatch(/You said/);
    for (const from of [clock, said]) {
      const focal = expectSameAsControl(testRange(from, 0, q, end), testRange(q, 0, q, end));
      expect(focal.raw.highlight).toMatch(/altitude\?\nCite a$/);
      expect(focal.quote).toBe(focal.raw.highlight);
    }
  });

  // Not changed, and not part of this fix (review Minor 2): a point BETWEEN two turns is in no turn, so
  // nothing says which message it belongs to. Pinned so a change to this scope is deliberate.
  it('a point between two turns (chatgpt-conversation.html) is in no turn: refused with the not-a-message reason, as before', async () => {
    await use('chatgpt');
    const doc = loadDom(read('chatgpt-conversation.html'), '/c/6acf73f9-4a00-83e8-9c29-2b25edf40e55');
    const turns = Array.from(doc.querySelectorAll(TURN)).filter((t) => !t.parentElement!.closest(TURN));
    // The outermost element of turn 2 that holds no other turn: the point just before it is between turns.
    let wrapper: Element = turns[1]!;
    while (!wrapper.parentElement!.contains(turns[0]!)) wrapper = wrapper.parentElement!;
    expect(wrapper.parentElement!.closest(TURN)).toBeNull();
    const q = textsUnder(turns[1]!.querySelector(BUBBLE)!)[0]!;
    const r = testRange(wrapper.parentNode!, indexIn(wrapper), q, 5);
    expect(readFocalAtClick(r, textOf(r))).toBeNull();
    expect(whyNotExplainable(r)).toMatch(/not part of a chat message/);
  });
});

// ---------------------------------------------------------------------------------------------
// claude.ai: the message element is the whole row (closestRow), so a point inside a row is never "beside"
// its message: the row's own text-less elements above the answer (an empty <i>, an empty span) are part of
// the answer row, and the click already finds the answer. The test shows that, and that what the click
// reads is exactly what the words alone give.

describe('claude.ai: a drag from a text-less element at the top of an answer row', () => {
  const ROW = '[data-testid="transcript-row"]';

  it('claude-conversation-2026-12.html: from the empty <i> at the top of answer row 1 into its first block, a code block: exactly as if started on the code', async () => {
    const a = await use('claude');
    const doc = loadDom(read('claude-conversation-2026-12.html'), '/chat/x');
    const row = doc.querySelector(`${ROW}[data-index="1"]`)!;
    const article = row.querySelector('article')!;
    const i = article.firstElementChild!;
    expect(i.tagName).toBe('I');
    expect(i.textContent).toBe('');
    expect(a.getMessageForNode(i)?.id, 'the row is the message: the start is already in it').toBe('1');
    // The answer's first readable words: it starts with a code block (whose label, "python", is chrome).
    const first = textsUnder(row.querySelector('[data-cds="Prose"] pre')!).find((t) => /\w{3}/.test(t.data))!;
    const s = first.data.search(/\S/);
    expectSameAsControl(testRange(i, 0, first, s + 12), testRange(first, s, first, s + 12));
  });

  // Fix round 1 (review Minor 1, the same check on claude.ai): the move skips the question row's hidden "You
  // said: …" heading (text the cleaning leaves out), so the highlight must still keep a two-line question's
  // line break. No capture has a multi-line question: a "\n" is INSERTED into question 2's text (one
  // pre-wrap <p>, as a question typed on two lines holds it).
  it('claude-conversation-2026-12.html: from the empty <i> at the top of question row 2 into the second line of a two-line question: exactly as if started on the question', async () => {
    await use('claude');
    const doc = loadDom(read('claude-conversation-2026-12.html'), '/chat/x');
    const row = doc.querySelector(`${ROW}[data-index="2"]`)!;
    const q = textsUnder(row.querySelector('[data-testid="user-message"]')!)[0]!;
    expect(q.data).toBe('make one in java');
    q.data = 'make one\nin java';
    const i = row.querySelector('article')!.firstElementChild!;
    expect(i.tagName).toBe('I');
    const focal = expectSameAsControl(testRange(i, 0, q, 14), testRange(q, 0, q, 14));
    expect(focal.raw.highlight).toBe('make one\nin ja');
  });

  // Not changed, and not part of this fix (an open item for all three sites): a point BETWEEN two rows (or
  // between two turns on ChatGPT) is in no row, so nothing says which message it belongs to. Pinned here so
  // a change is deliberate. Whether a real drag can start there was not seen live.
  it('the gap between two rows is in no row: refused with the not-a-message reason, as before', async () => {
    await use('claude');
    const doc = loadDom(read('claude-conversation-2026-12.html'), '/chat/x');
    const row = doc.querySelector(`${ROW}[data-index="1"]`)!;
    const first = textsUnder(row.querySelector('[data-cds="Prose"] pre')!).find((t) => /\w{3}/.test(t.data))!;
    const r = testRange(row.parentNode!, indexIn(row), first, first.data.search(/\S/) + 12);
    expect(readFocalAtClick(r, textOf(r))).toBeNull();
    expect(whyNotExplainable(r)).toMatch(/not part of a chat message/);
  });
});

// ---------------------------------------------------------------------------------------------
// The Gemini app

const SCROLLER = (inner: string) => `<infinite-scroller data-test-id="chat-history-container" class="chat-history">${inner}</infinite-scroller>`;
function oldLayout(name: string): string {
  const html = read(name);
  return html.includes('<infinite-scroller') ? SCROLLER('') + html : SCROLLER('') + SCROLLER(html);
}
const readableIn = (root: Element) => textsUnder(root).filter((t) => !exclusionAt(t, null) && !t.parentElement!.closest('[data-math]'));

describe('the Gemini app: a drag that starts beside the messages of a turn', () => {
  it('the old layout (gemini-app-three-turns.html): from the gap between question 1 and answer 1 into the answer', async () => {
    await use('gemini-app');
    const doc = loadDom(oldLayout('gemini-app-three-turns.html'), '/app/98a367e48f8c978e');
    const turn = doc.querySelector('div.conversation-container')!;
    const answer = turn.querySelector('model-response')!;
    const first = readableIn(answer.querySelector('message-content')!)[0]!; // the answer's first words
    const s = first.data.search(/\S/);
    const n = Math.min(first.data.length, s + 10);
    const control = testRange(first, s, first, n);
    expectSameAsControl(testRange(turn, indexIn(answer), first, n), control);
  });

  it('the old layout: from the empty placeholder under answer 1 (in the turn, real) into question 2', async () => {
    await use('gemini-app');
    const doc = loadDom(oldLayout('gemini-app-three-turns.html'), '/app/98a367e48f8c978e');
    const [turn1, turn2] = Array.from(doc.querySelectorAll('div.conversation-container'));
    const placeholder = Array.from(turn1!.children).find((c) => c.matches('div') && !c.matches('user-query, model-response'))!;
    expect(placeholder.textContent!.trim()).toBe('');
    const q = readableIn(turn2!.querySelector('user-query')!).find((t) => t.data.trim().length > 8)!;
    const s = q.data.search(/\S/);
    expectSameAsControl(testRange(placeholder, 0, q, s + 8), testRange(q, s, q, s + 8));
  });

  it('the old layout, the mirror: from answer 1\'s last words into the empty placeholder under it', async () => {
    await use('gemini-app');
    const doc = loadDom(oldLayout('gemini-app-three-turns.html'), '/app/98a367e48f8c978e');
    const turn1 = doc.querySelector('div.conversation-container')!;
    const placeholder = Array.from(turn1.children).find((c) => c.matches('div') && !c.matches('user-query, model-response'))!;
    const answer = turn1.querySelector('model-response message-content')!;
    const t = readableIn(answer).filter((x) => x.data.trim().length > 12 && before(x, placeholder)).at(-1)!;
    const end = t.data.trimEnd().length;
    const from = Math.max(0, end - 10);
    expectSameAsControl(testRange(t, from, placeholder, 0), testRange(t, from, t, end));
  });

  it('the 2026-12 layout (gemini-app-2026-12-content.html): from the gap between question 1 and answer 1 into the answer', async () => {
    await use('gemini-app');
    const doc = loadDom(read('gemini-app-2026-12-content.html'), '/app/094cb6d8f56722b5');
    const answer = doc.querySelector('section[data-test-id="model-response"]')!;
    const first = readableIn(answer.querySelector('[data-model-response-turn-id]')!)[0]!; // the answer's first words
    const s = first.data.search(/\S/);
    const n = Math.min(first.data.length, s + 10);
    expectSameAsControl(testRange(answer.parentNode!, indexIn(answer), first, n), testRange(first, s, first, n));
  });

  it('the old layout: a selection wholly in the empty placeholder keeps today\'s reason; unknown text beside the messages is never skipped', async () => {
    await use('gemini-app');
    const doc = loadDom(oldLayout('gemini-app-three-turns.html'), '/app/98a367e48f8c978e');
    const [turn1, turn2] = Array.from(doc.querySelectorAll('div.conversation-container'));
    const placeholder = Array.from(turn1!.children).find((c) => c.matches('div') && !c.matches('user-query, model-response'))!;
    const inside = testRange(placeholder, 0, placeholder, 0);
    expect(readFocalAtClick(inside, '')).toBeNull();
    expect(whyNotExplainable(inside)).toMatch(/unfamiliar message layout/);
    // Text in the turn that no exclusion names (inserted: no capture has any) may be a part of the chat we
    // have not seen: a drag from it, or across it, keeps the unfamiliar-layout reason.
    placeholder.insertAdjacentHTML('beforebegin', '<div><p>Words of an unknown part</p></div>');
    const unknown = textsUnder(placeholder.previousElementSibling!)[0]!;
    const q = readableIn(turn2!.querySelector('user-query')!).find((t) => t.data.trim().length > 8)!;
    const s = q.data.search(/\S/);
    for (const r of [testRange(unknown, 0, q, s + 8), testRange(turn1!, indexIn(placeholder.previousElementSibling!), q, s + 8)]) {
      expect(readFocalAtClick(r, textOf(r))).toBeNull();
      expect(whyNotExplainable(r)).toMatch(/unfamiliar message layout/);
    }
  });

  // Not changed (review Minor 2): in the 2026-12 layout a point in the article between two turns' wrappers is
  // outside the smallest element holding a turn's two sections, so it is in no turn. Pinned.
  it('the 2026-12 layout: a point between two turns\' wrappers is in no turn: refused with the not-a-message reason, as before', async () => {
    await use('gemini-app');
    const doc = loadDom(read('gemini-app-2026-12-content.html'), '/app/094cb6d8f56722b5');
    const questions = Array.from(doc.querySelectorAll('section[data-test-id="user-query"]'));
    let wrapper: Element = questions[1]!;
    while (!wrapper.parentElement!.contains(questions[0]!)) wrapper = wrapper.parentElement!;
    expect(wrapper.contains(doc.querySelectorAll('section[data-test-id="model-response"]')[1]!)).toBe(true); // turn 2's own wrapper
    const q = readableIn(questions[1]!).find((t) => t.data.trim().length > 8)!;
    const s = q.data.search(/\S/);
    const r = testRange(wrapper.parentNode!, indexIn(wrapper), q, s + 8);
    expect(readFocalAtClick(r, textOf(r))).toBeNull();
    expect(whyNotExplainable(r)).toMatch(/not part of a chat message/);
  });

  // Review Minor 3: the guard's second arm. Text beside the messages that a named exclusion holds may be
  // skipped. gemini-app-three-turns.html has the element (model-response-disclaimers, in the turn beside the
  // answer) but empty there; its "…can make mistakes" text is INSERTED, as the exclusion says it holds.
  it('the old layout: from the disclaimer text beside answer 1 (a named exclusion) into question 2: question 2\'s words only', async () => {
    await use('gemini-app');
    const doc = loadDom(oldLayout('gemini-app-three-turns.html'), '/app/98a367e48f8c978e');
    const [turn1, turn2] = Array.from(doc.querySelectorAll('div.conversation-container'));
    const disclaimers = turn1!.querySelector(':scope > model-response-disclaimers')!;
    expect(disclaimers.textContent!.trim()).toBe('');
    disclaimers.innerHTML = '<p>Gemini can make mistakes, so double-check it</p>';
    const text = textsUnder(disclaimers)[0]!;
    expect(exclusionAt(text, null)?.name).toBe('response disclaimers');
    const q = readableIn(turn2!.querySelector('user-query')!).find((t) => t.data.trim().length > 8)!;
    const s = q.data.search(/\S/);
    const focal = expectSameAsControl(testRange(text, 0, q, s + 8), testRange(q, s, q, s + 8));
    for (const out of [focal.raw.highlight, focal.quote, focal.raw.paragraph]) expect(out).not.toMatch(/mistakes/);
  });

  // Review Minor 1, checked here: the Gemini app reads the highlight from the selection as made (its own
  // cleaning), with no forced-cleaning branch after a move. A two-line question (a real capture) keeps its
  // line break when the drag starts in the turn beside it.
  it('the 2026-12 layout: from the point before a two-line question (in its turn) into its second line: exactly as if started on the question', async () => {
    await use('gemini-app');
    const doc = loadDom(read('gemini-app-2026-12-multiline-question.html'), '/app/23f632c32f5eff30');
    const question = doc.querySelector('section[data-test-id="user-query"]')!;
    const lines = readableIn(question);
    expect(lines.length).toBeGreaterThan(1);
    const second = lines[1]!;
    const n = Math.min(second.data.length, second.data.search(/\S/) + 6);
    const first = lines[0]!;
    const focal = expectSameAsControl(testRange(question.parentNode!, indexIn(question), second, n), testRange(first, 0, second, n));
    expect(focal.raw.highlight).toContain('\n');
  });
});
