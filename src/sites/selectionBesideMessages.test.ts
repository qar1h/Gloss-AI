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

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
});
