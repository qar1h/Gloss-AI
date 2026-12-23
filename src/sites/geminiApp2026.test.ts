// The Gemini app adapter on the 2026-12 layout (v12 Task G): the captures of that layout
// (fixtures/gemini-app-2026-12-*.html) and hand-built pages copying their structure, which send,
// stream, stop, redo, edit and switch chats as the capture timelines saw them
// (docs/superpowers/v12-gemini-capture-results.md, 02-06). Each test gets a fresh copy of the module: the numbering lives
// in module state for a page load.

import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SiteAdapter, SiteMessage } from './types';
import { rangeText, reanchor, saveTextAnchor } from '../content/ui/anchor';
import { testRange, textsUnder } from './testRange';
import { watchChatSwitch } from '../content/chatSwitch';

let adapter: Required<SiteAdapter>;

beforeEach(async () => {
  vi.resetModules();
  loadDom('<div></div>', '/app');
  adapter = (await import('./geminiApp')).geminiAppAdapter as Required<SiteAdapter>;
});

function loadDom(bodyHtml: string, pathname: string): Document {
  const { document } = parseHTML(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = document;
  g.location = { pathname };
  return document as unknown as Document;
}
const docOf = () => (globalThis as unknown as { document: Document }).document;

const CHAT = {
  content: '094cb6d8f56722b5',
  streaming: '64e40a74ca7d6a41',
  stopped: '5afe03bfef990a5e',
  sources: 'c39cfc4f2ee3e372',
  'multiline-question': '23f632c32f5eff30',
  'sources-reloaded': 'c39cfc4f2ee3e372', // the same chat after a reload: no data-stream-* attributes
  'ran-code': '9124dafd6e5f4c2f', // code the model ran, "Show code" closed
  'ran-code-open': '9124dafd6e5f4c2f', // the same answer, "Show code" open
} as const;
type Name = keyof typeof CHAT;
const fixtureHtml = (name: Name) => readFileSync(resolve(__dirname, '../../fixtures', `gemini-app-2026-12-${name}.html`), 'utf8');
const showFixture = (name: Name, path = `/app/${CHAT[name]}`) => loadDom(fixtureHtml(name), path);

const ANSWER = 'section[data-test-id="model-response"]';
const QUESTION = 'section[data-test-id="user-query"]';
const ids = (messages: { id: string }[]) => messages.map((m) => m.id);
const P = (slot: number, role: 'user' | 'assistant') => String(slot * 2 + (role === 'assistant' ? 1 : 0));

let chatCounter = 0;
const nextChat = () => `c0ffee${(++chatCounter).toString(16).padStart(10, '0')}`;

const jslog = (turnId: string, chat: string) =>
  `188576;track:impression,attention;BardVeMetadataKey:${btoa(JSON.stringify([[`r_${turnId}`, `c_${chat}`, null, `rc_${turnId}`]]))};mutable:true`;

interface TurnOptions {
  /** data-turn-status; null leaves it off. Default settled. */
  status?: string | null;
  /** No answer id yet (the first moments of writing). */
  noId?: boolean;
  question?: string;
  answer?: string;
  stopped?: boolean;
  /** Another chat's id in the answer section's jslog (a page that disagrees with the URL). */
  chatInJslog?: string;
  /** Extra HTML in the answer section beside the body. */
  beside?: string;
  /** Only the question section (no answer after it). */
  noAnswer?: boolean;
}

/** One turn as the 2026-12 fixtures have it: a wrapper with the question and answer sections. */
function turn(id: string, chat: string, o: TurnOptions = {}): string {
  const q = o.question ?? `question ${id}`;
  const a = o.answer ?? `answer ${id}`;
  const status = o.status === undefined ? 'settled' : o.status;
  const question =
    `<section aria-label="You" data-test-id="user-query"><div><div data-testid="user-prompt-bubble" dir="ltr"><div data-testid="user-prompt-content"><p dir="ltr">${q}</p></div></div>` +
    `<div data-testid="user-turn-actions"><button aria-label="Copy prompt" type="button"><span aria-hidden="true">content_copy</span></button></div></div></section>`;
  const stop = o.stopped ? '<div data-suppress-highlight-to-ask="" role="status"><div></div><span>You stopped this response</span><div></div></div>' : '';
  const answer =
    `<section aria-label="Gemini" data-test-id="model-response"${status === null ? '' : ` data-turn-status="${status}"`} jslog="${jslog(id, o.chatInJslog ?? chat)}">` +
    (o.beside ?? '') +
    `<div data-inline-copy-host=""${o.noId ? '' : ` data-model-response-turn-id="r_${id}"`}><div><div data-inline-copy-host=""><div><p dir="ltr"><span>${a}</span></p></div></div></div>${stop}</div>` +
    `<div aria-label="Response actions" data-testid="chat-response-action-bar" role="toolbar"><div><button type="button"><span aria-hidden="true">thumb_up</span></button></div></div>` +
    `</section>`;
  return `<div id="${id}"><div>${question}${o.noAnswer ? '' : answer}</div></div>`;
}

const article = (turns: string[]) => `<article aria-label="Conversation"><h1>Conversation with Gemini</h1><div>${turns.join('')}</div></article>`;
const page = (turns: string[]) => `<div data-chat-scrollport="" data-id="base-ui-viewport"><div role="presentation">${article(turns)}</div></div>`;

/** Shows the page and lets the adapter see it, as its own watcher does on every change of the list. */
function show(chat: string, turns: string[], path = `/app/${chat}`): Document {
  const doc = loadDom(page(turns), path);
  adapter.getAllMessages();
  return doc;
}

describe('the content fixture (3 turns: lists and a table, code, math)', () => {
  it('numbers the messages from the base slot, question then answer, and the elements are the sections', () => {
    showFixture('content');
    const messages = adapter.getAllMessages();
    expect(ids(messages)).toEqual(['10000', '10001', '10002', '10003', '10004', '10005']);
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user', 'assistant']);
    for (const m of messages) expect(m.element.matches(m.role === 'user' ? QUESTION : ANSWER)).toBe(true);
  });

  it('reads through the reader: the question once without its buttons; code, math and lists as blocks', () => {
    showFixture('content');
    const [q0, a0, , a1, , a2] = adapter.getAllMessages();
    expect(adapter.getMessageContent(q0!.element)).toMatch(/^Explain how a bicycle gear works\./);
    expect(adapter.getMessageContent(q0!.element)).not.toMatch(/content_copy/);
    expect(adapter.getMessageContent(a0!.element)).toContain('\n\n- Front chainrings are attached');
    expect(adapter.getMessageContent(a1!.element)).toContain('\n    pairs = []');
    expect(adapter.getMessageContent(a2!.element)).toContain('$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$');
    expect(adapter.getMessageText(a1!.element)).not.toMatch(/\n/);
    for (const m of [a0, a1, a2]) expect(adapter.getMessageContent(m!.element)).not.toMatch(/thumb_up|content_copy/);
  });

  it("finds an answer's question in its own turn, and the messages before it", () => {
    showFixture('content');
    const question = adapter.getUserQuestionFor('10005');
    expect(question.status).toBe('found');
    expect(question.message!.id).toBe('10004');
    expect(question.message!.text).toMatch(/^Show the quadratic formula/);
    const recent = adapter.getRecentMessages('10004', 2);
    expect(ids(recent.messages)).toEqual(['10002', '10003']);
    expect(recent.endsAtGap).toBe(false);
    expect(adapter.getRecentMessages('10001', 3).endsAtGap).toBe(true);
  });

  it('knows the last message, not the chat length', () => {
    showFixture('content');
    expect(adapter.getLastMessagePosition()).toBe(10005);
    expect(adapter.getChatLength()).toBeNull();
  });

  it('the transcript root is the scroll area (a chat switch keeps it while it replaces the conversation)', () => {
    const doc = showFixture('content');
    const root = adapter.getTranscriptRoot()!;
    expect(root.hasAttribute('data-chat-scrollport')).toBe(true);
    expect(root.querySelectorAll(ANSWER)).toHaveLength(3);
    // The conversation is replaced (a switch): the root is the same element, and it holds the new one.
    const old = doc.querySelector('article')!;
    const replacement = doc.createElement('article');
    replacement.innerHTML = '<div></div>';
    old.replaceWith(replacement);
    expect(adapter.getTranscriptRoot()).toBe(root);
    expect(root.contains(replacement)).toBe(true);
  });

  it('watches the status and the answer id (the finish), and reports a generation', () => {
    showFixture('content');
    expect(adapter.observedAttributes).toEqual(expect.arrayContaining(['data-turn-status', 'data-model-response-turn-id']));
    expect(adapter.getIndexGeneration()).toMatch(/:094cb6d8f56722b5:0$/);
  });

  it('isMessageCurrent: true for the section on the page, false once it is gone', () => {
    const doc = showFixture('content');
    const message = adapter.getAllMessages()[5]!;
    expect(adapter.isMessageCurrent!(message)).toBe(true);
    doc.querySelectorAll(ANSWER)[2]!.parentElement!.parentElement!.remove();
    expect(adapter.isMessageCurrent!(message)).toBe(false);
  });

  it('reports nothing unread on any of the four captures (the live accounting)', () => {
    for (const name of ['content', 'sources', 'stopped', 'ran-code', 'ran-code-open'] as const) {
      showFixture(name);
      expect(adapter.getAllMessages().length, name).toBeGreaterThan(0);
      expect(adapter.getUnrecognizedRowIds(), name).toEqual([]);
    }
  });
});

describe('which chat the page shows (the per-answer jslog guard, per conversation)', () => {
  it('reads nothing when the page is another chat than the URL, and says so', () => {
    showFixture('content', '/app/0000000000000001');
    expect(adapter.getAllMessages()).toEqual([]);
    expect(adapter.getIndexGeneration()).toBeNull();
    expect(adapter.explainBlockedReason!(docOf().querySelector(`${ANSWER} p`)!)).toMatch(/can't tell which chat/);
  });

  it("logs what it waits for: the URL's chat and the chats on the page, short ids only", () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      showFixture('content', '/app/0000000000000001');
      adapter.getAllMessages();
      const line = info.mock.calls.find((c) => String(c[0]).includes('waiting for the page to show chat'))!;
      expect(String(line[0])).toContain('per conversation');
      expect(line[1]).toEqual([['094cb6d8…']]);
    } finally {
      info.mockRestore();
    }
  });

  it('reads nothing while the conversation is empty (a first visit loads for about half a second)', () => {
    loadDom(page([]), `/app/${CHAT.content}`);
    expect(adapter.getAllMessages()).toEqual([]);
    expect(adapter.getLastMessagePosition()).toBeNull();
  });

  // The in-between moment of a switch (capture 6d): the address is the new chat's, the article is
  // still the old chat's for about 186 ms, then the whole article is replaced.
  it('a switch: waits while the old article is on the page under the new address, and reads the new chat once its article is there', () => {
    const doc = showFixture('content');
    expect(adapter.getAllMessages()).toHaveLength(6);
    (globalThis as unknown as { location: { pathname: string } }).location = { pathname: `/app/${CHAT.sources}` };
    expect(adapter.getAllMessages()).toEqual([]);
    expect(adapter.getIndexGeneration()).toBeNull();
    expect(adapter.explainBlockedReason!(doc.querySelector(`${ANSWER} p`)!)).toMatch(/can't tell which chat/);
    // Gemini replaces the article; its parent stays.
    const incoming = parseHTML(`<!doctype html><html><body>${fixtureHtml('sources')}</body></html>`).document.querySelector('article')!;
    doc.querySelector('article')!.replaceWith(incoming as unknown as Node);
    expect(ids(adapter.getAllMessages())).toEqual(['10000', '10001']);
    expect(adapter.explainBlockedReason!(doc.querySelector(`${ANSWER} p`)!)).toBeNull();
  });

  describe('with the chat-switch watch (Task 11), in the same in-between moment', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it('the popup closes once, while the adapter waits; the next read works without a reload', () => {
      const doc = showFixture('content');
      const clickId = adapter.getConversationId();
      const onSwitch = vi.fn();
      const info = vi.spyOn(console, 'info').mockImplementation(() => {});
      try {
        const stop = watchChatSwitch({ clickId, readId: () => adapter.getConversationId(), onSwitch });
        vi.advanceTimersByTime(1000);
        expect(onSwitch).not.toHaveBeenCalled();
        (globalThis as unknown as { location: { pathname: string } }).location = { pathname: `/app/${CHAT.sources}` };
        vi.advanceTimersByTime(600);
        expect(onSwitch).toHaveBeenCalledTimes(1);
        expect(adapter.getAllMessages()).toEqual([]); // the old article is still there: wait
        const incoming = parseHTML(`<!doctype html><html><body>${fixtureHtml('sources')}</body></html>`).document.querySelector('article')!;
        doc.querySelector('article')!.replaceWith(incoming as unknown as Node);
        vi.advanceTimersByTime(2000);
        expect(onSwitch).toHaveBeenCalledTimes(1);
        expect(adapter.getAllMessages()).toHaveLength(2);
        stop();
      } finally {
        info.mockRestore();
      }
    });
  });

  it('a conversation with one answer of another chat is refused, and recovers the moment it is gone', () => {
    const chat = nextChat();
    const doc = show(chat, [turn('aa01', chat), turn('aa02', chat, { chatInJslog: 'ffffffffffffffff' })]);
    expect(adapter.getAllMessages()).toEqual([]);
    doc.getElementById('aa02')!.remove();
    expect(ids(adapter.getAllMessages())).toEqual([P(5000, 'user'), P(5000, 'assistant')]);
  });

  it("judges each answer by its own section's jslog, not by every jslog inside it", () => {
    const chat = nextChat();
    const foreign = `<span jslog="${jslog('zz99', 'ffffffffffffffff')}">a link to another chat</span>`;
    show(chat, [turn('aa01', chat), turn('aa02', chat, { answer: `see ${foreign}` })]);
    expect(adapter.getAllMessages()).toHaveLength(4);
  });

  it('the real fixture: the answer section is the one carrier of each answer, and code blocks inside carry the same chat', () => {
    const doc = showFixture('content');
    for (const section of Array.from(doc.querySelectorAll(ANSWER))) {
      expect(section.getAttribute('jslog')).toMatch(/BardVeMetadataKey:/);
      // Another carrier inside (a code block's) names the same chat here; it is never what decides.
      section.querySelectorAll('[data-testid="code-block"]').forEach((cb) => cb.setAttribute('jslog', jslog('zz', 'ffffffffffffffff')));
    }
    expect(adapter.getAllMessages()).toHaveLength(6);
  });
});

describe('finished (decision 10, 2026-12): status settled AND the answer id; the window stops at the first unfinished turn', () => {
  it('the real streaming fixture: not placed; a highlight there says it is being written', () => {
    const doc = showFixture('streaming');
    expect(adapter.getAllMessages()).toEqual([]);
    const p = doc.querySelector(`${ANSWER} p`)!;
    expect(adapter.getMessageForNode(p)).toBeNull();
    expect(adapter.explainBlockedReason!(p)).toMatch(/still being written/);
    expect(adapter.isStreaming(doc.querySelector(ANSWER) as HTMLElement)).toBe(true);
    expect(adapter.isStreaming(doc.querySelector(QUESTION) as HTMLElement)).toBe(true); // its question waits with it
  });

  it('the content chat with the streaming turn appended: the three turns before it are read, the streaming one cut', () => {
    const doc = showFixture('content');
    const streaming = parseHTML(`<!doctype html><html><body>${fixtureHtml('streaming')}</body></html>`).document;
    const wrapper = streaming.querySelector('[data-testid="latest-turn-exchange"]')!;
    // Same chat as the content fixture, as it would be if the user asked there.
    wrapper.querySelector(ANSWER)!.setAttribute('jslog', jslog('d17ba3371c16e06e', CHAT.content));
    doc.querySelector('[data-testid="latest-turn-exchange"]')!.parentElement!.appendChild(wrapper as unknown as Node);
    expect(ids(adapter.getAllMessages())).toEqual(['10000', '10001', '10002', '10003', '10004', '10005']);
    const p = doc.querySelectorAll(`${ANSWER} p`);
    expect(adapter.explainBlockedReason!(p[p.length - 1]!)).toMatch(/still being written/);
    expect(adapter.getLastMessagePosition()).toBe(10005); // a new tail being written follows the last placed turn
  });

  it.each([
    ['pending', { status: 'pending', noId: true }],
    ['streaming without an id yet', { status: 'streaming', noId: true }],
    ['streaming with its id', { status: 'streaming' }],
    ['settled but no id', { status: 'settled', noId: true }],
    ['no status at all', { status: null }],
    ['an unknown status', { status: 'reticulating' }],
  ] as const)('%s: not finished, refused visibly, the turn above read', (_name, options) => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      const chat = nextChat();
      const doc = show(chat, [turn('aa01', chat), turn('aa02', chat, options)]);
      expect(ids(adapter.getAllMessages())).toEqual([P(5000, 'user'), P(5000, 'assistant')]);
      const p = doc.getElementById('aa02')!.querySelector(`${ANSWER} p`)!;
      expect(adapter.getMessageForNode(p)).toBeNull();
      expect(adapter.explainBlockedReason!(p)).toMatch(/still being written/);
      expect(adapter.isStreaming(doc.getElementById('aa02')!.querySelector(ANSWER) as HTMLElement)).toBe(true);
    } finally {
      info.mockRestore();
    }
  });

  it('logs an unknown status once, the value only', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      const chat = nextChat();
      show(chat, [turn('aa01', chat), turn('aa02', chat, { status: 'reticulating', answer: 'SECRETTEXT' })]);
      adapter.getAllMessages();
      adapter.getAllMessages();
      const lines = info.mock.calls.map((c) => c.map(String).join(' ')).filter((l) => l.includes('reticulating'));
      expect(lines).toHaveLength(1);
      expect(lines[0]).not.toContain('SECRETTEXT');
    } finally {
      info.mockRestore();
    }
  });

  it('the blocked-reason debug log shows the status through the same filter (a value that could be text is never shown)', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      const chat = nextChat();
      const doc = show(chat, [turn('aa01', chat), turn('aa02', chat, { status: 'SECRETSTATUS with spaces' }), turn('aa03', chat, { status: 'reticulating' })]);
      adapter.explainBlockedReason!(doc.getElementById('aa02')!.querySelector(`${ANSWER} p`)!);
      adapter.explainBlockedReason!(doc.getElementById('aa03')!.querySelector(`${ANSWER} p`)!);
      const logged = info.mock.calls.filter((c) => String(c[0]).includes('cannot explain')).map((c) => (c[1] as { status: string }).status);
      expect(logged).toEqual(['(an unexpected format)', 'reticulating']);
      expect(JSON.stringify(info.mock.calls)).not.toContain('SECRETSTATUS');
    } finally {
      info.mockRestore();
    }
  });

  it('a finished turn below an unfinished one waits; the turn above the cut is readable', () => {
    const chat = nextChat();
    const doc = show(chat, [turn('aa01', chat), turn('aa02', chat, { status: 'streaming' }), turn('aa03', chat)]);
    const below = doc.getElementById('aa03')!.querySelector(`${ANSWER} p`)!;
    expect(adapter.getMessageForNode(below)).toBeNull();
    expect(adapter.explainBlockedReason!(below)).toMatch(/above this one is still being written/);
    expect(adapter.getMessageForNode(doc.getElementById('aa01')!.querySelector(`${ANSWER} p`)!)).not.toBeNull();
  });

  // Never seen; the rule decides it. A question with no answer after it has no identity, so it is an
  // unfinished turn: the window stops there and everything below it waits, with a visible reason.
  it('a question with no answer after it, in the middle of the page: the window stops there; it is never read on a guess', () => {
    const chat = nextChat();
    const doc = show(chat, [turn('aa01', chat), turn('aa02', chat, { noAnswer: true }), turn('aa03', chat)]);
    expect(ids(adapter.getAllMessages())).toEqual([P(5000, 'user'), P(5000, 'assistant')]);
    const lone = doc.getElementById('aa02')!.querySelector(`${QUESTION} p`)!;
    expect(adapter.getMessageForNode(lone)).toBeNull();
    expect(adapter.explainBlockedReason!(lone)).toMatch(/still being written/);
    expect(adapter.explainBlockedReason!(doc.getElementById('aa03')!.querySelector(`${ANSWER} p`)!)).toMatch(/above this one is still being written/);
  });

  it('a question just sent (its answer section not there yet) is the tail being written', () => {
    const chat = nextChat();
    show(chat, [turn('aa01', chat), turn('aa02', chat, { noAnswer: true })]);
    expect(adapter.getAllMessages()).toHaveLength(2);
    expect(adapter.getLastMessagePosition()).toBe(Number(P(5000, 'assistant')));
  });
});

describe('send, redo and edit (decision 9): quiet, and the numbers stay right', () => {
  it('sending keeps every older answer node and its number; two sections are added', () => {
    const chat = nextChat();
    const doc = show(chat, [turn('aa01', chat), turn('aa02', chat)]);
    const before = adapter.getAllMessages();
    const generation = adapter.getIndexGeneration();
    doc.querySelector('article > div')!.insertAdjacentHTML('beforeend', turn('aa03', chat, { status: 'pending', noId: true }));
    expect(adapter.getAllMessages()).toEqual(before);
    doc.getElementById('aa03')!.remove();
    doc.querySelector('article > div')!.insertAdjacentHTML('beforeend', turn('aa03', chat));
    const after = adapter.getAllMessages();
    expect(after.slice(0, 4)).toEqual(before);
    expect(ids(after).slice(4)).toEqual([P(5002, 'user'), P(5002, 'assistant')]);
    expect(adapter.getIndexGeneration()).toBe(generation);
  });

  it('a redo (the last two sections replaced, a new answer id) takes the old numbers; no reset, no note', () => {
    const chat = nextChat();
    const doc = show(chat, [turn('aa01', chat), turn('aa02', chat), turn('aa03', chat)]);
    const generation = adapter.getIndexGeneration();
    doc.getElementById('aa03')!.remove();
    doc.querySelector('article > div')!.insertAdjacentHTML('beforeend', turn('bb03', chat, { status: 'pending', noId: true }));
    expect(adapter.getAllMessages()).toHaveLength(4);
    expect(adapter.getLastMessagePosition()).toBe(Number(P(5001, 'assistant'))); // the replaced turn's rows go
    doc.getElementById('bb03')!.remove();
    doc.querySelector('article > div')!.insertAdjacentHTML('beforeend', turn('bb03', chat, { answer: 'a new answer' }));
    const messages = adapter.getAllMessages();
    expect(ids(messages).slice(4)).toEqual([P(5002, 'user'), P(5002, 'assistant')]);
    expect(adapter.getMessageContent(messages[5]!.element)).toBe('a new answer');
    expect(adapter.getIndexGeneration()).toBe(generation);
    expect(adapter.getOrderStatus!(P(5002, 'assistant')).note).toBeNull();
  });

  it('an edit of the first message replaces the chat: numbering restarts, a new generation, still no note', () => {
    const chat = nextChat();
    show(chat, [turn('aa01', chat), turn('aa02', chat)]);
    show(chat, [turn('cc01', chat)]);
    expect(ids(adapter.getAllMessages())).toEqual([P(5000, 'user'), P(5000, 'assistant')]);
    expect(adapter.getIndexGeneration()).toMatch(/:1$/);
    expect(adapter.getOrderStatus!(P(5000, 'assistant'))).toMatchObject({ retrieval: 'ok', note: null });
  });
});

describe('the stopped answer (decision 11): read like any other, with a note; the notice is never content', () => {
  it('the real stopped fixture', () => {
    showFixture('stopped');
    const [, answer] = adapter.getAllMessages();
    const content = adapter.getMessageContent(answer!.element);
    expect(content.length).toBeGreaterThan(2000);
    expect(content).not.toContain('You stopped this response');
    expect(adapter.getOrderStatus!(answer!.id).note).toBe('this answer was stopped before it finished');
  });

  it('the content is the same with or without the notice; no notice, no note', () => {
    const chat = nextChat();
    show(chat, [turn('aa01', chat, { stopped: true }), turn('aa02', chat)]);
    const [, stopped, , plain] = adapter.getAllMessages();
    expect(adapter.getMessageContent(stopped!.element)).toBe('answer aa01');
    expect(adapter.getOrderStatus!(stopped!.id).note).toBe('this answer was stopped before it finished');
    expect(adapter.getOrderStatus!(plain!.id).note).toBeNull();
    expect(adapter.getOrderStatus!(P(5000, 'user')).note).toBeNull();
  });

  it('a highlight in the notice gets the "around the answer" reason', () => {
    const doc = showFixture('stopped');
    const notice = doc.querySelector('[data-suppress-highlight-to-ask][role="status"] span')!;
    expect(adapter.getMessageForNode(notice)).toBeNull();
    expect(adapter.explainBlockedReason!(notice)).toMatch(/around the answer/);
  });
});

// The chip's every path (highlight, paragraph, boundaries, both pages): geminiAppChips.test.ts.
describe.each(['sources', 'sources-reloaded'] as const)('the %s fixture: chips are not read, links are', (name) => {
  const CHIP = 'p span[data-hide-from-message-actions] > button';

  it('no site name of a chip is read into the answer; the text of every link is', () => {
    const doc = showFixture(name);
    const [, answer] = adapter.getAllMessages();
    const content = adapter.getMessageContent(answer!.element);
    const firstChip = doc.querySelector(CHIP)!;
    const cited = firstChip.closest('p')!.firstElementChild!.textContent!.replace(/\s+/g, ' ').trim();
    expect(cited.length).toBeGreaterThan(20);
    expect(content).toContain(cited);
    expect(content).not.toContain(`${cited}${firstChip.textContent!.trim()}`);
    expect(content).not.toContain(`${cited} ${firstChip.textContent!.trim()}`);
    for (const link of Array.from(doc.querySelectorAll('a[data-test-id="inline-prose-link"]'))) {
      expect(content).toContain(link.textContent!.replace(/\s+/g, ' ').trim());
    }
  });

  it('a highlight on a chip gets a reason, not an explanation', () => {
    const doc = showFixture(name);
    const chip = doc.querySelector(`${CHIP} span span`)!;
    expect(adapter.getMessageForNode(chip)).toBeNull();
    expect(adapter.explainBlockedReason!(chip)).toMatch(/around the answer/);
  });
});

describe('a highlight in the parts around an answer', () => {
  it('the action bar, the code label and a list marker: the general reason', () => {
    const doc = showFixture('content');
    for (const selector of [
      '[data-testid="chat-response-action-bar"] button span',
      '[data-testid="code-block"] > [data-suppress-highlight-to-ask] span',
      'ol li > [data-hide-from-message-actions] span',
    ]) {
      const el = doc.querySelector(selector)!;
      expect(el, selector).not.toBeNull();
      expect(adapter.getMessageForNode(el), selector).toBeNull();
      expect(adapter.explainBlockedReason!(el), selector).toMatch(/around the answer/);
    }
  });

  // Task 15b fix 4 (review Minor 3): a button under or beside the question is not "around the answer".
  it('the question expand toggle and the question buttons: a reason worded for the question', () => {
    for (const [name, selector] of [
      ['ran-code', '[data-testid="user-prompt-collapse-toggle"] span span'],
      ['ran-code', '[data-testid="user-turn-actions"] button span'],
      ['content', '[data-testid="user-turn-actions"] button span'],
    ] as const) {
      const doc = showFixture(name);
      const el = doc.querySelector(selector)!;
      expect(el, selector).not.toBeNull();
      expect(adapter.getMessageForNode(el), selector).toBeNull();
      const why = adapter.explainBlockedReason!(el)!;
      expect(why, selector).toMatch(/question/);
      expect(why, selector).not.toMatch(/answer/);
      expect(why, selector).not.toMatch(/\bGemini\b(?! app| API)/);
    }
  });

  it('text beside the answer body (never seen: a thinking panel, say) is not explainable, and the debug log reports it by structure', () => {
    const chat = nextChat();
    const doc = show(chat, [turn('aa01', chat, { beside: '<div><button>Show thinking</button><div><p>SECRETTHOUGHT</p></div></div>' })]);
    const thought = doc.querySelector(`${ANSWER} > div > div > p`)!;
    expect(thought.textContent).toBe('SECRETTHOUGHT');
    expect(adapter.getMessageForNode(thought)).toBeNull();
    expect(adapter.explainBlockedReason!(thought)).toMatch(/around the answer/);
    expect(adapter.getMessageContent(adapter.getAllMessages()[1]!.element)).toBe('answer aa01');
    const rows = adapter.getUnrecognizedRowIds();
    expect(rows.some((r) => r.includes('excluded outside the answer body'))).toBe(true);
    expect(rows.join(' ')).not.toContain('SECRETTHOUGHT');
    expect(rows.join(' ')).not.toContain('Show thinking');
  });

  it('the answer itself is explainable; the heading outside every message is not part of one', () => {
    const doc = showFixture('content');
    const p = doc.querySelector(`${ANSWER} p`)!;
    expect(adapter.getMessageForNode(p)).not.toBeNull();
    expect(adapter.explainBlockedReason!(p)).toBeNull();
    expect(adapter.explainBlockedReason!(doc.querySelector('article > h1')!)).toMatch(/not part of a chat message/);
  });
});

// v12 Task 15b item 2: code the model ran in the 2026-12 layout (`[data-testid="ice-code-block"]`).
describe.each(['ran-code', 'ran-code-open'] as const)('the %s fixture: code the model ran is left out (decision 8)', (name) => {
  const RAN = '[data-testid="ice-code-block"]';
  const ranReason = /code the model ran/;

  it('the whole message has no toggle label, ran code or output; the ordinary code block is in it', () => {
    const doc = showFixture(name);
    const [, answer] = adapter.getAllMessages();
    const content = adapter.getMessageContent(answer!.element);
    expect(content).not.toMatch(/Show code|Hide code|code_off|Code output|c = math\.sqrt|\n5\.0\n/);
    const ordinary = Array.from(doc.querySelectorAll('[data-testid="code-block"]')).find((cb) => !cb.closest(RAN))!;
    expect(content).toContain(ordinary.querySelector('pre')!.textContent!.split('\n').find((l) => l.includes('def '))!.trimEnd());
  });

  it('a highlight in the toggle, the ran code or its output gets the ran-code reason', () => {
    const doc = showFixture(name);
    const ran = doc.querySelector(RAN)!;
    for (const el of [
      ran.querySelector('[data-testid="toggle-code-button"] span')!,
      ran.querySelector('[data-testid="toggle-code-button"] span[aria-hidden="true"]')!,
      ran.querySelector('pre code')!,
      ran.querySelector('[aria-label="Code output"] pre')!,
    ]) {
      const t = textsUnder(el)[0]!;
      expect(adapter.getMessageForNode(t)).toBeNull();
      expect(adapter.explainBlockedReason!(t)).toMatch(ranReason);
    }
  });

  it('a label inside the ran block ("Python", "Code output") gets the ran-code reason too (Task 15b fix 3)', () => {
    const doc = showFixture(name);
    const ran = doc.querySelector(RAN)!;
    const labels = Array.from(ran.querySelectorAll('[data-suppress-highlight-to-ask] > span')).filter((s) => !s.closest('button'));
    expect(labels.map((l) => l.textContent!.trim())).toEqual(['Python', 'Code output']);
    for (const label of labels) {
      const t = textsUnder(label)[0]!;
      expect(adapter.getMessageForNode(t)).toBeNull();
      expect(adapter.explainBlockedReason!(t)).toMatch(ranReason);
    }
    // The ordinary block's label keeps the general reason.
    const ordinary = Array.from(doc.querySelectorAll('[data-testid="code-block"]')).find((cb) => !cb.closest(RAN))!;
    expect(adapter.explainBlockedReason!(textsUnder(ordinary.querySelector('[data-suppress-highlight-to-ask] > span')!)[0]!)).toMatch(/around the answer/);
  });

  it('a selection from "Show code" into the next paragraph: highlight and quote are only the paragraph words', () => {
    const doc = showFixture(name);
    const ran = doc.querySelector(RAN)!;
    const toggle = textsUnder(ran.querySelector('[data-testid="toggle-code-button"]')!)[0]!;
    const after = Array.from(doc.querySelectorAll(`${ANSWER} p`)).find((p) => !ran.contains(p) && textsUnder(p).length > 0)!;
    const first = textsUnder(after)[0]!;
    const end = Math.min(20, first.data.length);
    const range = testRange(toggle, 0, first, end);
    const words = first.data.slice(0, end).trim();
    expect(words.length).toBeGreaterThan(5);
    expect(adapter.getFormulaHighlight(range)).toBe(words);
    expect(adapter.getSelectionText(range)).toBe(words);
    expect(adapter.getParagraphAround(range)).toBe(words);
  });

  it('a selection from the paragraph before the ran block to the one after: those two lines, nothing between', () => {
    const doc = showFixture(name);
    const ran = doc.querySelector(RAN)!;
    const intro = doc.createElement('p');
    intro.textContent = 'Intro words.';
    ran.before(intro);
    const after = Array.from(doc.querySelectorAll(`${ANSWER} p`)).find((p) => p !== intro && !ran.contains(p) && textsUnder(p).length > 0)!;
    const last = textsUnder(after).at(-1)!;
    const range = testRange(intro.firstChild!, 0, last, last.data.length);
    const expected = `Intro words.\n${adapter.getParagraphAround(testRange(last, 0, last, 1))}`;
    expect(adapter.getFormulaHighlight(range)).toBe(expected);
    expect(adapter.getSelectionText(range)).toBe(expected);
    expect(adapter.getParagraphAround(range)).toBe(expected);
  });
});

describe('getParagraphAround: the paragraph as it is indexed', () => {
  const fake = (node: Node, text: string) => ({ commonAncestorContainer: node, toString: () => text }) as unknown as Range;

  it('a list item, a table cell (its whole row), code (with its newlines), a question', () => {
    const doc = showFixture('content');
    const [, a0] = adapter.getAllMessages();
    const blocks = adapter.getMessageContent(a0!.element).split('\n\n');
    const li = doc.querySelector('ul li p span')!;
    expect(blocks).toContain(`- ${adapter.getParagraphAround(fake(li.firstChild!, 'x'))}`);
    const td = doc.querySelector('td p span')!;
    expect(adapter.getParagraphAround(fake(td.firstChild!, 'x'))).toBe('Low gear | Small front, large rear | Steep climbs and starting from a stop');
    const code = doc.querySelector('pre code')!;
    expect(adapter.getParagraphAround(fake(code, 'def'))).toContain('\n');
    const question = doc.querySelector(`${QUESTION} p`)!;
    expect(adapter.getParagraphAround(fake(question.firstChild!, 'Explain'))).toMatch(/^Explain how a bicycle gear works\./);
  });
});

// Live check G11: a highlight in a question with indented lines.
describe('a highlight in a question with several lines', () => {
  const lines = (doc: Document) => Array.from(doc.querySelectorAll(`${QUESTION} [data-testid="user-prompt-content"] > p`)).map((p) => textsUnder(p)[0]!);

  it('the capture: the highlighted lines keep their breaks and indentation, and are found in the paragraph', () => {
    const doc = showFixture('multiline-question');
    const [first, def, total, ret] = lines(doc);
    const whole = first!.data.trimEnd() + '\ndef add(a, b):\n    total = a + b\n    return total';
    const two = testRange(def!, 0, total!, total!.data.length);
    expect(adapter.getFormulaHighlight(two)).toBe('def add(a, b):\n    total = a + b');
    expect(adapter.getParagraphAround(two)).toBe(whole);
    const indented = testRange(total!, 0, ret!, ret!.data.length);
    expect(adapter.getFormulaHighlight(indented)).toBe('    total = a + b\n    return total');
    expect(adapter.getParagraphAround(indented)).toBe(whole);
    const word = testRange(total!, 4, total!, 9);
    expect(adapter.getFormulaHighlight(word)).toBe('total');
    expect(adapter.getParagraphAround(word)).toBe(whole);
    expect(adapter.getSelectionText(two)).toBeNull(); // the popup quotes what the browser shows
  });

  it('lines without indentation are not glued, and a highlight over an empty line keeps it', () => {
    const chat = nextChat();
    const doc = show(chat, [turn('aa01', chat, { question: 'line one</p><p dir="ltr">line two</p><p dir="ltr"><br></p><p dir="ltr">  after it' })]);
    const [one, two, after] = Array.from(doc.querySelectorAll(`${QUESTION} p`)).flatMap((p) => textsUnder(p));
    expect(adapter.getParagraphAround(testRange(one!, 0, two!, 8))).toBe('line one\nline two');
    const across = testRange(two!, 5, after!, after!.data.length);
    expect(adapter.getFormulaHighlight(across)).toBe('two\n\n  after it');
    expect(adapter.getParagraphAround(across)).toBe('line one\nline two\n\n  after it');
  });
});

describe('getFormulaHighlight: a selection that is all one formula', () => {
  function textsIn(el: Element): Text[] {
    const out: Text[] = [];
    const walker = el.ownerDocument.createTreeWalker(el, 4);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n as Text).data.trim()) out.push(n as Text);
    return out;
  }
  const over = (first: Text, last: Text, common: Node) =>
    ({ startContainer: first, startOffset: 0, endContainer: last, endOffset: last.data.length, commonAncestorContainer: common, toString: () => '' }) as unknown as Range;
  const byMath = (doc: Document, tex: string) => Array.from(doc.querySelectorAll('[data-math]')).find((m) => m.getAttribute('data-math') === tex)!;

  it('inline gives $…$ (found in its paragraph); display gives $$…$$', () => {
    const doc = showFixture('content');
    const inline = byMath(doc, 'ax^2 + bx + c = 0');
    const glyphs = textsIn(inline.querySelector('[aria-hidden="true"]')!);
    const range = over(glyphs[0]!, glyphs[glyphs.length - 1]!, inline);
    expect(adapter.getFormulaHighlight(range)).toBe('$ax^2 + bx + c = 0$');
    expect(adapter.getParagraphAround(range)).toContain('$ax^2 + bx + c = 0$');
    const display = byMath(doc, 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}');
    const t = textsIn(display.querySelector('[aria-hidden="true"]')!);
    expect(adapter.getFormulaHighlight(over(t[0]!, t[t.length - 1]!, display))).toBe('$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$');
  });
});

// v12 Task 13 (item 6, M5): a selection of words and a whole formula, on the 2026-12 layout, after a
// reload too (a reload drops every data-stream-* attribute: no formula rule may depend on them).
describe('getFormulaHighlight / getSelectionText: words with whole formulas (v12 Task 13)', () => {
  function textsIn(el: Element): Text[] {
    const out: Text[] = [];
    const walker = el.ownerDocument.createTreeWalker(el, 4);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n as Text).data.trim()) out.push(n as Text);
    return out;
  }
  const over = (first: Text, last: Text, common: Node) =>
    ({ startContainer: first, startOffset: 0, endContainer: last, endOffset: last.data.length, commonAncestorContainer: common, toString: () => '' }) as unknown as Range;
  const byMath = (doc: Document, tex: string) => Array.from(doc.querySelectorAll('[data-math]')).find((m) => m.getAttribute('data-math') === tex)!;
  const INLINE = '$ax^2 + bx + c = 0$';

  /** A selection from the first text of the paragraph holding the inline formula to its last. */
  function wholeParagraph(doc: Document): { range: Range; p: Element } {
    const p = byMath(doc, 'ax^2 + bx + c = 0').closest('p')!;
    const t = textsIn(p);
    return { range: over(t[0]!, t[t.length - 1]!, p), p };
  }

  for (const stripped of [false, true]) {
    it(`word + whole inline formula + word: $…$ once, in highlight and quote${stripped ? ' (every data-stream-* attribute removed)' : ''}`, () => {
      const doc = showFixture('content');
      if (stripped) {
        for (const el of Array.from(doc.querySelectorAll('*'))) {
          for (const a of Array.from(el.attributes)) if (a.name.startsWith('data-stream')) el.removeAttribute(a.name);
        }
        expect(doc.querySelectorAll('[data-stream-block], [data-stream-chunk]').length).toBe(0);
      }
      const { range, p } = wholeParagraph(doc);
      const out = adapter.getFormulaHighlight(range)!;
      expect(out).not.toBeNull();
      expect(out.split(INLINE).length - 1).toBe(1);
      expect(out).not.toContain('ax2');
      expect(adapter.getSelectionText(range)).toBe(out);
      expect(adapter.getParagraphAround(range)).toContain(out);
      void p;
    });
  }

  it('a whole display formula between words is $$…$$', () => {
    const doc = showFixture('content');
    const display = byMath(doc, 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}');
    const answer = display.closest(ANSWER)!;
    const t = textsIn(answer);
    const at = t.indexOf(textsIn(display)[0]!);
    const after = t[t.indexOf(textsIn(display).at(-1)!) + 1]!;
    const out = adapter.getFormulaHighlight(over(t[at - 1]!, after, answer))!;
    expect(out).toContain('$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$');
    expect(out.split('$$x =').length - 1).toBe(1);
  });

  it('a selection starting inside a formula keeps that formula\'s glyphs, whole ones are replaced', () => {
    const doc = showFixture('content');
    const { range, p } = wholeParagraph(doc);
    const glyphs = textsIn(byMath(doc, 'ax^2 + bx + c = 0').querySelector('[aria-hidden="true"]')!);
    const last = textsIn(p).at(-1)!;
    const partial = { ...range, startContainer: glyphs[1]!, startOffset: 0, endContainer: last, endOffset: last.data.length, commonAncestorContainer: p } as unknown as Range;
    const out = adapter.getFormulaHighlight(partial);
    // Only part of the one formula, nothing else to replace: the browser's text is sent.
    expect(out === null || !out.includes(INLINE)).toBe(true);
  });

  it('with a citation chip inside the selection: no chip name, the formula once', () => {
    const doc = showFixture('content');
    const { range, p } = wholeParagraph(doc);
    const chip = '<span data-hide-from-message-actions=""><button type="button"><span><span><span>CHIPNAME</span></span></span></button></span>';
    p.insertAdjacentHTML('beforeend', chip);
    const t = textsIn(p);
    const wide = over(t[0]!, t[t.length - 1]!, p);
    const out = adapter.getFormulaHighlight(wide)!;
    expect(out).not.toContain('CHIPNAME');
    expect(out.split(INLINE).length - 1).toBe(1);
    expect(adapter.getSelectionText(wide)).toBe(out);
    void range;
  });
});

// F9 / F9a (v12 Task 10): the popup follows the highlight by a text anchor saved at the click. In the
// 2026-12 layout sending a message keeps every older answer's nodes (capture 6c), so the kept range
// still holds, and finding it again by message id and text through this adapter also works.
describe('F9 / F9a: a highlight in an older answer survives a send', () => {
  /** A Range stand-in (linkedom's has no setStart/setEnd), as in anchor.test.ts. */
  function fakeRange(doc: Document, start: [Node, number], end: [Node, number]) {
    const r = {
      startContainer: start[0],
      startOffset: start[1],
      endContainer: end[0],
      endOffset: end[1],
      commonAncestorContainer: start[0] === end[0] ? start[0] : doc.body,
      collapsed: false,
      setStart(node: Node, offset: number) {
        r.startContainer = node;
        r.startOffset = offset;
      },
      setEnd(node: Node, offset: number) {
        r.endContainer = node;
        r.endOffset = offset;
        r.commonAncestorContainer = r.startContainer === node ? node : doc.body;
      },
    };
    return r;
  }

  it('the message element and the offsets are unchanged; the re-find gives the same text at the same place', () => {
    const doc = showFixture('content');
    (doc as unknown as { createRange: () => unknown }).createRange = () => fakeRange(doc, [doc.body, 0], [doc.body, 0]);
    const message = adapter.getAllMessages().find((m) => m.id === '10001')!;
    const text = Array.from(message.element.querySelectorAll('p span')).map((s) => s.firstChild).find((n) => n?.textContent?.includes('derailleur'))!;
    const at = text.textContent!.indexOf('derailleur');
    const range = fakeRange(doc, [text, at], [text, at + 'derailleur'.length]) as unknown as Range;
    const saved = saveTextAnchor(range, message);
    expect(saved.text).toBe('derailleur');

    // The user sends a message: two sections are appended; nothing older is touched.
    const node = message.element;
    doc.querySelector('article > div')!.insertAdjacentHTML('beforeend', turn('0123456789abcdef', CHAT.content, { question: 'thanks' }));
    const after = adapter.getAllMessages();
    expect(ids(after)).toEqual(['10000', '10001', '10002', '10003', '10004', '10005', '10006', '10007']);
    const same: SiteMessage = after.find((m) => m.id === '10001')!;
    expect(same.element).toBe(node);
    expect(rangeText(range, same.element)).toBe('derailleur'); // F9: the kept range still holds
    const again = reanchor(saved, after)!; // F9a: found again by id and text
    expect(again).not.toBeNull();
    expect(again.startContainer).toBe(text);
    expect(again.startOffset).toBe(at);
  });
});

// Review M4a: the debug log is behind the toggle, so a chat holding parts no capture shows is also
// said once per chat per page load, toggle or not, by kind and count only.
describe('parts no capture shows: said once per chat, debug toggle or not (structure only)', () => {
  const THINKING = '<div><button>Show thinking</button><div><p>SECRETTHOUGHT</p></div></div>';
  // At info level (a heads-up, not an error: asked for 2026-12-20), and never as a warning.
  const infoLines = (info: { mock: { calls: unknown[][] } }): string[] =>
    info.mock.calls.map((c) => c.map(String).join(' ')).filter((l) => l.includes('no captured layout shows'));

  it('text beside the answer body: one line for the chat however often it is read, by kind and count, never text', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      const chat = nextChat();
      show(chat, [turn('aa01', chat, { beside: THINKING }), turn('aa02', chat)]);
      for (let i = 0; i < 3; i++) adapter.getAllMessages();
      adapter.getUnrecognizedRowIds();
      const lines = infoLines(info);
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain('1 turn of chat c0ffee00…');
      expect(lines[0]).toContain('excluded outside the answer body (2 pieces of text)');
      expect(lines[0]).not.toMatch(/SECRETTHOUGHT|Show thinking|aa01/);
    } finally {
      info.mockRestore();
    }
  });

  it('a turn added later is looked at too; once said, the chat is not said again; another chat is said on its own', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      const chat = nextChat();
      show(chat, [turn('aa01', chat)]);
      expect(infoLines(info)).toHaveLength(0);
      show(chat, [turn('aa01', chat), turn('aa02', chat, { beside: THINKING })]); // a new answer arrives
      expect(infoLines(info)).toHaveLength(1);
      show(chat, [turn('aa01', chat), turn('aa02', chat, { beside: THINKING }), turn('aa03', chat, { beside: THINKING })]);
      expect(infoLines(info)).toHaveLength(1);
      const other = nextChat();
      show(other, [turn('bb01', other, { answer: 'Kept.</p><div role="tablist"><p>SECRETTAB</p></div><p>more' })]);
      const lines = infoLines(info);
      expect(lines).toHaveLength(2);
      expect(lines[1]).toContain('unfamiliar [role="tablist"] (1 piece of text)');
      expect(lines[1]).not.toContain('SECRETTAB');
    } finally {
      info.mockRestore();
    }
  });

  it('none of the 2026-12 captures is said', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      for (const name of Object.keys(CHAT) as Name[]) {
        showFixture(name);
        adapter.getAllMessages();
      }
      expect(infoLines(info)).toEqual([]);
    } finally {
      info.mockRestore();
    }
  });
});

// Review M4b: the 2026-12 layout has no custom elements, so a new control drawn as plain elements
// would be read silently. Read text under aria-hidden, or under a role no capture has, is flagged.
describe('the tripwire for plain-element chrome in the answer body (2026-12)', () => {
  const rowsFor = (answer: string) => {
    const chat = nextChat();
    show(chat, [turn('aa01', chat, { answer })]);
    return adapter.getUnrecognizedRowIds().join(' ');
  };

  it('read text under aria-hidden="true" is flagged, still read, and never shown', () => {
    const rows = rowsFor('Kept.</p><div aria-hidden="true"><p>SECRETHIDDEN</p></div><p>more');
    expect(rows).toContain('unfamiliar [aria-hidden="true"]');
    expect(rows).not.toContain('SECRETHIDDEN');
    expect(adapter.getMessageContent(adapter.getAllMessages()[1]!.element)).toContain('SECRETHIDDEN'); // nothing lost live
  });

  it('a role other than presentation, group or region is flagged with its keyword; any other value is not shown', () => {
    expect(rowsFor('Kept.</p><div role="tabpanel"><p>SECRETPANEL</p></div><p>more')).toContain('unfamiliar [role="tabpanel"]');
    const odd = rowsFor('Kept.</p><div role="Not A Role SECRETROLE"><p>x</p></div><p>more');
    expect(odd).toContain('unfamiliar [role] of an unexpected format');
    expect(odd).not.toContain('SECRETROLE');
  });

  it('the roles every capture has are not flagged', () => {
    expect(rowsFor('Kept.</p><div role="presentation"><div role="group"><div role="region"><p>fine</p></div></div></div><p>more')).toBe('');
  });
});

describe('the layout is picked per page', () => {
  it('a page with a scroll area is read as the 2026-12 layout; without one, as the old layout', () => {
    showFixture('content');
    expect(adapter.getAllMessages()).toHaveLength(6);
    const old = readFileSync(resolve(__dirname, '../../fixtures/gemini-app-three-turns.html'), 'utf8');
    loadDom(`<infinite-scroller data-test-id="chat-history-container"></infinite-scroller>${old}`, '/app/98a367e48f8c978e');
    expect(adapter.getAllMessages()).toHaveLength(6);
    expect(adapter.getAllMessages()[0]!.element.tagName.toLowerCase()).toBe('user-query');
  });
});

describe('guard: the Gemini app adapter never reads rendered text', () => {
  it('no file of the adapter uses innerText (every turn has content-visibility: auto; off screen it has no rendered text)', () => {
    const files = readdirSync(__dirname).filter((f) => /^geminiApp.*\.ts$/.test(f) && !f.endsWith('.test.ts'));
    expect(files.length).toBeGreaterThanOrEqual(2);
    for (const f of files) expect(readFileSync(resolve(__dirname, f), 'utf8'), f).not.toMatch(/innerText|outerText/);
  });
});
