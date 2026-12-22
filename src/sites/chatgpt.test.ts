// The ChatGPT adapter, checked against the real conversation fixture and against small
// hand-built windows that slide, jump, conflict and stream. The windows mimic what the live
// probes showed (3-12 consecutive turns mounted at a time).

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SiteAdapter } from './types';

let adapter: SiteAdapter;
let CHANGED_EARLIER_NOTE = '';
let chatCounter = 0;
const nextChat = () => `test-chat-${++chatCounter}`;

function loadDom(bodyHtml: string, pathname: string): Document {
  const { document } = parseHTML(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = document;
  g.location = { pathname };
  return document as unknown as Document;
}

beforeAll(async () => {
  loadDom('<div></div>', '/');
  ({ chatgptAdapter: adapter, CHANGED_EARLIER_NOTE } = await import('./chatgpt'));
});

interface TurnOptions {
  state?: string;
  user?: string | null;
  assistant?: string | null;
  assistantRenderers?: number;
  /** Extra markup inside the turn, next to the question and the answer (an unfamiliar layout). */
  extra?: string;
}

function turn(id: string, o: TurnOptions = {}): string {
  const user =
    o.user === null
      ? ''
      : `<div data-user-message-bubble="true"><div class="whitespace-pre-wrap">${o.user ?? `question ${id}`}</div></div>`;
  const renderers = o.assistant === null ? 0 : (o.assistantRenderers ?? 1);
  // The real nesting: the answer element wraps the renderer (fixtures/chatgpt-conversation.html).
  const assistant = Array.from(
    { length: renderers },
    (_, i) => `<div data-markdown-text-style="assistant-message"><div data-dil-message-id="m-${id}-${i}"><p>${o.assistant ?? `answer ${id}`}</p></div></div>`,
  ).join('');
  return `<div class="wrapper"><div data-turn-key="${id}"><div data-content-search-turn-key="fallback-turn-0"><div data-talvt-turn-state="${o.state ?? 'complete'}">${user}${assistant}${o.extra ?? ''}</div></div></div></div>`;
}

/** Shows `turns` as the mounted window of chat `chat` (what the page does as you scroll). */
function show(chat: string, turns: string[]): Document {
  return loadDom(`<div data-thread-find-target="conversation">${turns.join('')}</div>`, `/c/${chat}`);
}

const ids = (messages: { id: string }[]) => messages.map((m) => m.id);
const P = (slot: number, role: 'user' | 'assistant') => String(slot * 2 + (role === 'assistant' ? 1 : 0));

describe('chatgptAdapter.getConversationId', () => {
  it('reads /c/<id>, also under a GPT or project path, and is null elsewhere', () => {
    const cases: [string, string | null][] = [
      ['/c/abc-123', 'abc-123'],
      ['/g/g-p-123-name/c/abc-123', 'abc-123'],
      ['/c/abc-123/', 'abc-123'],
      ['/', null],
      ['/share/abc-123', null],
      ['/gpts', null],
    ];
    for (const [path, expected] of cases) {
      loadDom('', path);
      const id = adapter.getConversationId();
      if (expected === null) expect(id, path).toBeNull();
      else expect(id, path).toMatch(new RegExp(`^${expected}~[a-z0-9]+$`)); // namespaced by page load
    }
  });

  it('gives the same id for the whole page load, so the index of this load is one set of rows', () => {
    loadDom('', '/c/abc-123');
    const first = adapter.getConversationId();
    loadDom('', '/c/abc-123');
    expect(adapter.getConversationId()).toBe(first);
  });

  it('names its page-load token, the one its rows are filed under (the lock protects exactly them)', () => {
    loadDom('', '/c/abc-123');
    expect(adapter.pageLoadToken).toBeTruthy();
    expect(adapter.getConversationId()).toBe(`abc-123~${adapter.pageLoadToken}`);
  });
});

describe('chatgptAdapter on the real conversation fixture (3 turns)', () => {
  const html = readFileSync(resolve(__dirname, '../../fixtures/chatgpt-conversation.html'), 'utf8');
  const chat = '6acf73f9-4a00-83e8-9c29-2b25edf40e55'; // the id the fixture itself carries

  it('numbers the messages from the base slot, user then assistant, in chat order', () => {
    loadDom(html, `/c/${chat}`);
    const messages = adapter.getAllMessages();
    expect(ids(messages)).toEqual([10000, 10001, 10002, 10003, 10004, 10005].map(String));
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user', 'assistant']);
    expect(messages[0]!.element.matches('[data-user-message-bubble]')).toBe(true);
    expect(messages[1]!.element.matches('[data-markdown-text-style="assistant-message"]')).toBe(true);
    expect(messages[1]!.element.querySelector('[data-dil-message-id]')).not.toBeNull(); // this layout has the renderer inside
  });

  it('returns the same ids when asked again (stable within the session)', () => {
    loadDom(html, `/c/${chat}`);
    expect(ids(adapter.getAllMessages())).toEqual(ids(adapter.getAllMessages()));
  });

  it('reads message content as the blocks the chunker will index', () => {
    loadDom(html, `/c/${chat}`);
    const [user0, assistant0] = adapter.getAllMessages();
    expect(adapter.getMessageContent(user0!.element)).toBe('Explain palindrome number');
    const content = adapter.getMessageContent(assistant0!.element);
    expect(content).toContain('A palindrome number is a number that reads the same');
    const blocks = adapter.getMessageBlocks(assistant0!.element);
    // The code block is read once (the prose mentions "num = 121" too, which is not a duplicate).
    expect(blocks.filter((b) => b.type === 'code' && b.text.includes('num = 121'))).toHaveLength(1);
    expect(content).toContain(blocks.find((b) => b.type === 'code')!.text);
    expect(adapter.getMessageText(assistant0!.element)).not.toMatch(/\s{2}|\n/); // flattened: a change-detection key
  });

  it('finds the question of an answer: the user message of the same turn', () => {
    loadDom(html, `/c/${chat}`);
    const q = adapter.getUserQuestionFor('10003');
    expect(q.status).toBe('found');
    expect(q.message?.id).toBe('10002');
    expect(q.message?.text.startsWith('Tell which language is')).toBe(true);
  });

  it('lists the messages just before one, oldest first, and says when the walk ran out of page', () => {
    loadDom(html, `/c/${chat}`);
    const enough = adapter.getRecentMessages('10005', 2);
    expect(ids(enough.messages)).toEqual(['10003', '10004']);
    expect(enough.endsAtGap).toBe(false);
    const short = adapter.getRecentMessages('10001', 3);
    expect(ids(short.messages)).toEqual(['10000']);
    expect(short.endsAtGap).toBe(true); // we cannot know the chat starts here, so say "not loaded"
  });

  it('maps a node inside a message to that message, and a node in the action bar to nothing', () => {
    const doc = loadDom(html, `/c/${chat}`);
    const answer = doc.querySelectorAll('[data-dil-message-id]')[1]!;
    expect(adapter.getMessageForNode(answer.querySelector('p')!.firstChild!)?.id).toBe('10003');
    expect(adapter.getMessageForNode(doc.querySelectorAll('[data-user-message-bubble]')[2]!)?.id).toBe('10004');
    expect(adapter.getMessageForNode(doc.querySelector('button[aria-label="Copy"]')!)).toBeNull();
  });

  it('gives the block around a selection as the paragraph, and the plain text for a user message', () => {
    const doc = loadDom(html, `/c/${chat}`);
    const p = doc.querySelectorAll('[data-dil-message-id]')[0]!.querySelector('p')!;
    const fake = (el: Element, text: string) => ({ commonAncestorContainer: el, toString: () => text }) as unknown as Range;
    expect(adapter.getParagraphAround(fake(p, 'palindrome'))).toBe((p.textContent ?? '').replace(/\s+/g, ' ').trim());
    const bubble = doc.querySelectorAll('[data-user-message-bubble]')[0]!;
    expect(adapter.getParagraphAround(fake(bubble, 'palindrome'))).toBe('Explain palindrome number');
  });

  it('reads the transcript root and the attributes worth watching', () => {
    const doc = loadDom(html, `/c/${chat}`);
    expect(adapter.getTranscriptRoot()).toBe(doc.querySelector('[data-thread-find-target="conversation"]'));
    expect(adapter.observedAttributes).toContain('data-talvt-turn-state');
    expect(adapter.getLastMessagePosition()).toBeNull();
    expect(adapter.getChatLength()).toBeNull();
  });

  it('refuses to read while the URL and the page disagree about which chat this is (mid-navigation)', () => {
    loadDom(html, '/c/some-other-chat');
    expect(adapter.getAllMessages()).toEqual([]);
    expect(adapter.getIndexGeneration?.()).toBeNull();
  });
});

describe('chatgptAdapter: a window that slides keeps its numbers', () => {
  it('numbers a turn the same wherever it is in the window', () => {
    const chat = nextChat();
    show(chat, ['a', 'b', 'c'].map((i) => turn(i)));
    expect(ids(adapter.getAllMessages())).toEqual([P(5000, 'user'), P(5000, 'assistant'), P(5001, 'user'), P(5001, 'assistant'), P(5002, 'user'), P(5002, 'assistant')]);
    show(chat, ['b', 'c', 'd', 'e'].map((i) => turn(i)));
    const after = adapter.getAllMessages();
    expect(ids(after.slice(0, 2))).toEqual([P(5001, 'user'), P(5001, 'assistant')]);
    expect(ids(after.slice(-2))).toEqual([P(5004, 'user'), P(5004, 'assistant')]);
  });

  it('numbers turns discovered above the first window with lower numbers', () => {
    const chat = nextChat();
    show(chat, ['c', 'd'].map((i) => turn(i)));
    adapter.getAllMessages(); // every window is looked at when it appears (the adapter's own tracker does this live)
    show(chat, ['a', 'b', 'c'].map((i) => turn(i)));
    expect(ids(adapter.getAllMessages()).slice(0, 2)).toEqual([P(4998, 'user'), P(4998, 'assistant')]);
  });

  it('keeps the generation while it only slides', () => {
    const chat = nextChat();
    show(chat, ['a', 'b'].map((i) => turn(i)));
    const first = adapter.getIndexGeneration?.();
    show(chat, ['b', 'c'].map((i) => turn(i)));
    expect(adapter.getIndexGeneration?.()).toBe(first);
    expect(first).toMatch(new RegExp(`:${chat}:0$`));
  });

  it('keeps every chat on its own frame', () => {
    const one = nextChat();
    const two = nextChat();
    show(one, ['a', 'b'].map((i) => turn(i)));
    adapter.getAllMessages();
    show(two, ['x', 'y'].map((i) => turn(i)));
    expect(ids(adapter.getAllMessages())[0]).toBe(P(5000, 'user'));
    show(one, ['b', 'c'].map((i) => turn(i)));
    expect(ids(adapter.getAllMessages())[0]).toBe(P(5001, 'user')); // chat one remembered b
  });
});

describe('chatgptAdapter: a window that is not connected (a jump)', () => {
  /** Establishes a frame on a, b, c, then jumps to x, y, z, which touch nothing known. */
  function jump() {
    const chat = nextChat();
    show(chat, ['a', 'b', 'c'].map((i) => turn(i)));
    adapter.getAllMessages();
    const generation = adapter.getIndexGeneration?.();
    show(chat, ['x', 'y', 'z'].map((i) => turn(i)));
    return { chat, generation };
  }

  it('indexes nothing from it', () => {
    jump();
    expect(adapter.getAllMessages()).toEqual([]);
  });

  it('leaves the generation alone: a jump is not a conflict', () => {
    const { generation } = jump();
    expect(adapter.getIndexGeneration?.()).toBe(generation);
  });

  it('still lets Explain work there, in a window-local numbering, with retrieval switched off and a note', () => {
    jump();
    const hit = adapter.getMessageForNode(document.querySelectorAll('[data-dil-message-id]')[1]!); // y's answer
    expect(hit).not.toBeNull();
    expect(Number(hit!.id)).toBeGreaterThanOrEqual(200_000); // far from the indexed frame's 10000s: no collision
    const status = adapter.getOrderStatus!(hit!.id);
    expect(status.retrieval).toBe('disabled');
    expect(status.note).toMatch(/isn't connected/);
    expect(adapter.getUserQuestionFor(hit!.id).message?.id).toBe(String(Number(hit!.id) - 1)); // y's own question
    expect(ids(adapter.getRecentMessages(hit!.id, 2).messages)).toEqual([String(Number(hit!.id) - 2), String(Number(hit!.id) - 1)]);
  });

  it('places the window as soon as it touches a turn that was indexed', () => {
    const { chat } = jump();
    show(chat, ['c', 'x', 'y'].map((i) => turn(i))); // c is known (slot 5002); x and y sit right after it
    expect(ids(adapter.getAllMessages())[0]).toBe(P(5002, 'user'));
    expect(ids(adapter.getAllMessages()).slice(-2)).toEqual([P(5004, 'user'), P(5004, 'assistant')]);
  });

  it('numbers a reconnecting window from the turn it shares, including turns above it', () => {
    const chat = nextChat();
    show(chat, ['d', 'e', 'f'].map((i) => turn(i))); // d=5000, e=5001, f=5002
    adapter.getAllMessages();
    show(chat, ['a', 'b', 'c'].map((i) => turn(i))); // jumped: detached
    expect(adapter.getAllMessages()).toEqual([]);
    show(chat, ['b', 'c', 'd'].map((i) => turn(i))); // shares d: b=4998, c=4999
    expect(ids(adapter.getAllMessages())).toEqual([P(4998, 'user'), P(4998, 'assistant'), P(4999, 'user'), P(4999, 'assistant'), P(5000, 'user'), P(5000, 'assistant')]);
  });
});

describe('chatgptAdapter: a conflict is detected, rebuilt from, and stays visible', () => {
  it('restarts the frame when an earlier message was edited, and says so on every later explanation', () => {
    const chat = nextChat();
    show(chat, ['a', 'b', 'c', 'd'].map((i) => turn(i)));
    adapter.getAllMessages();
    const before = adapter.getIndexGeneration?.();
    expect(adapter.getOrderStatus!(P(5001, 'assistant')).note).toBeNull();

    show(chat, ['a', 'b', 'X'].map((i) => turn(i))); // c was edited into X
    const after = adapter.getIndexGeneration?.();
    expect(after).not.toBe(before);
    const messages = adapter.getAllMessages();
    expect(ids(messages)[0]).toBe(P(5000, 'user')); // renumbered from the base

    const status = adapter.getOrderStatus!(messages[1]!.id);
    expect(status.retrieval).toBe('ok');
    expect(status.note).toMatch(/changed earlier on this page/);
    // v12: the page-wide part of the note is named, so the popup's short line can put it last.
    expect(status.pageWideNote).toBe(CHANGED_EARLIER_NOTE);
    expect(status.note).toContain(CHANGED_EARLIER_NOTE);
    expect(status.indexGeneration).toBe(after);

    show(chat, ['b', 'X', 'Y'].map((i) => turn(i))); // later, a normal slide
    expect(adapter.getOrderStatus!(P(5001, 'assistant')).note).toMatch(/changed earlier on this page/); // sticky
    expect(adapter.getIndexGeneration?.()).toBe(after); // but no further rebuild
  });
});

describe('chatgptAdapter: a message that is still being written', () => {
  it('is left out until it is complete, and takes the next number then', () => {
    const chat = nextChat();
    show(chat, [turn('a'), turn('b'), turn('c', { state: 'in_progress' })]);
    expect(ids(adapter.getAllMessages())).toEqual([P(5000, 'user'), P(5000, 'assistant'), P(5001, 'user'), P(5001, 'assistant')]);
    expect(adapter.isStreaming(document.querySelectorAll<HTMLElement>('[data-dil-message-id]')[2]!)).toBe(true);
    expect(adapter.getMessageForNode(document.querySelectorAll('[data-dil-message-id]')[2]!)).toBeNull();
    show(chat, [turn('a'), turn('b'), turn('c')]);
    expect(ids(adapter.getAllMessages()).slice(-2)).toEqual([P(5002, 'user'), P(5002, 'assistant')]);
  });

  it('does not start a conflict if the key changes when the turn finishes', () => {
    const chat = nextChat();
    show(chat, [turn('a'), turn('b'), turn('temp-key', { state: 'in_progress' })]);
    adapter.getAllMessages();
    const generation = adapter.getIndexGeneration?.();
    show(chat, [turn('a'), turn('b'), turn('real-key')]);
    adapter.getAllMessages();
    expect(adapter.getIndexGeneration?.()).toBe(generation);
    expect(adapter.getOrderStatus!(P(5002, 'assistant')).note).toBeNull();
  });

  it('treats a turn after a streaming one as not placed either (it is not consecutive with anything we trust)', () => {
    const chat = nextChat();
    show(chat, [turn('a'), turn('b', { state: 'in_progress' }), turn('c')]);
    expect(ids(adapter.getAllMessages())).toEqual([P(5000, 'user'), P(5000, 'assistant')]);
  });
});

describe('chatgptAdapter: turns that are not the usual user + assistant pair', () => {
  it('numbers a user-only turn and gives it no assistant message, without disturbing its neighbours', () => {
    const chat = nextChat();
    show(chat, [turn('a'), turn('b', { assistant: null }), turn('c')]);
    expect(ids(adapter.getAllMessages())).toEqual([
      P(5000, 'user'), P(5000, 'assistant'), P(5001, 'user'), P(5002, 'user'), P(5002, 'assistant'),
    ]);
  });

  it('walks back past the missing answer of a user-only turn', () => {
    const chat = nextChat();
    show(chat, [turn('a'), turn('b', { assistant: null }), turn('c')]);
    // before c's answer: c's question, then b's question, then a's answer (b has no answer to skip to)
    expect(ids(adapter.getRecentMessages(P(5002, 'assistant'), 3).messages)).toEqual([
      P(5000, 'assistant'), P(5001, 'user'), P(5002, 'user'),
    ]);
  });

  it('has no question for an answer whose turn has no user message', () => {
    const chat = nextChat();
    show(chat, [turn('a'), turn('b', { user: null })]);
    expect(adapter.getUserQuestionFor(P(5001, 'assistant')).status).toBe('none');
  });

  it('reports a turn with two answer bodies instead of guessing which is the answer, and keeps its slot', () => {
    const chat = nextChat();
    show(chat, [turn('a'), turn('b', { assistantRenderers: 2 }), turn('c')]);
    expect(ids(adapter.getAllMessages())).toEqual([P(5000, 'user'), P(5000, 'assistant'), P(5002, 'user'), P(5002, 'assistant')]);
    expect(adapter.getUnrecognizedRowIds().join(' ')).toMatch(/\bb\b/);
    expect(adapter.getUnrecognizedRowIds().join(' ')).toContain('div[data-turn-key]'); // the turn's tag and attribute names
    expect(adapter.getMessageForNode(document.querySelectorAll('[data-dil-message-id]')[1]!)).toBeNull();
  });
});

describe('chatgptAdapter.isMessageCurrent (F5)', () => {
  it('is true for a message whose element is still that message', () => {
    show(nextChat(), ['a', 'b'].map((i) => turn(i)));
    for (const m of adapter.getAllMessages()) expect(adapter.isMessageCurrent!(m)).toBe(true);
  });

  it('is false once the page has replaced the element, even though the turn key is the same', () => {
    const chat = nextChat();
    show(chat, ['a', 'b'].map((i) => turn(i)));
    const before = adapter.getAllMessages();
    show(chat, ['a', 'b'].map((i) => turn(i))); // same turns, new DOM nodes (a recycled row)
    for (const m of before) expect(adapter.isMessageCurrent!(m)).toBe(false);
    for (const m of adapter.getAllMessages()) expect(adapter.isMessageCurrent!(m)).toBe(true);
  });

  it('is false once the message has been scrolled out of the window', () => {
    const chat = nextChat();
    show(chat, ['a', 'b', 'c'].map((i) => turn(i)));
    const first = adapter.getAllMessages()[0]!;
    show(chat, ['c', 'd', 'e'].map((i) => turn(i)));
    expect(adapter.isMessageCurrent!(first)).toBe(false);
  });

  it('is false when the id now belongs to a different element (a recycled row showing another turn)', () => {
    const chat = nextChat();
    show(chat, ['a', 'b'].map((i) => turn(i)));
    adapter.getAllMessages();
    const doc = show(chat, ['a', 'b'].map((i) => turn(i)));
    const stale = { id: String(5000 * 2), role: 'user' as const, element: doc.createElement('div') };
    expect(adapter.isMessageCurrent!(stale)).toBe(false);
  });
});

describe('chatgptAdapter: the page must agree with the URL about the chat on every turn (F7)', () => {
  it('refuses to read a mixed render in which a later turn already belongs to another chat', () => {
    const chat = nextChat();
    const own = `<div data-chatgpt-selection-conversation-id="${chat}"></div>`;
    const other = '<div data-chatgpt-selection-conversation-id="some-other-chat"></div>';
    const html = [turn('a'), turn('b')].map((t, i) => t.replace('<p>', (i === 0 ? own : other) + '<p>')).join('');
    loadDom(`<div data-thread-find-target="conversation">${html}</div>`, `/c/${chat}`);
    expect(adapter.getAllMessages()).toEqual([]);
  });

  it('reads normally when every turn agrees', () => {
    const chat = nextChat();
    const own = `<div data-chatgpt-selection-conversation-id="${chat}"></div>`;
    const html = [turn('a'), turn('b')].map((t) => t.replace('<p>', own + '<p>')).join('');
    loadDom(`<div data-thread-find-target="conversation">${html}</div>`, `/c/${chat}`);
    expect(adapter.getAllMessages()).toHaveLength(4);
  });
});

describe('chatgptAdapter.explainBlockedReason: a selection the adapter cannot read says why', () => {
  const reason = (node: Node) => adapter.explainBlockedReason!(node);
  const q = <T extends Element>(selector: string) => document.querySelector(selector) as unknown as T;
  let info: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });
  afterEach(() => info.mockRestore());

  it('has nothing to say about a message it can read', () => {
    show(nextChat(), [turn('a')]);
    const node = q('[data-dil-message-id] p');
    expect(adapter.getMessageForNode(node)).not.toBeNull();
    expect(reason(node)).toBeNull();
  });

  it('says so for a part of a turn that is neither the question nor the answer (an action bar, an unfamiliar layout)', () => {
    show(nextChat(), [turn('a', { extra: '<button aria-label="Copy" id="bar">x</button>' })]);
    expect(reason(q('#bar'))).toMatch(/unfamiliar message layout/);
  });

  it('says so for the content of a question-only turn that is rendered some other way, and logs only its structure', () => {
    show(nextChat(), [turn('q', { assistant: null, extra: '<div data-some-new-renderer="1"><p id="x">picture caption</p></div>' })]);
    const node = q('#x');
    expect(adapter.getMessageForNode(node)).toBeNull();
    expect(reason(node)).toMatch(/unfamiliar message layout/);
    const logged = JSON.stringify(info.mock.calls);
    expect(logged).toContain('data-some-new-renderer'); // what a fixture needs in order to teach us the layout
    expect(logged).not.toContain('picture caption'); // never the chat's text
  });

  it('logs the chain of elements from the selection up to the turn, as tags and attribute names, so a new layout can be learned from one click', () => {
    show(nextChat(), [
      turn('q', {
        assistant: null,
        extra: '<section data-message-author-role="assistant" data-legacy-wrapper="1" class="markdown prose"><h2 id="h">INVEST heading text</h2></section>',
      }),
    ]);
    expect(reason(q('#h'))).toMatch(/unfamiliar message layout/);
    const logged = JSON.stringify(info.mock.calls);
    expect(logged).toContain('selectedPath');
    expect(logged).toContain('h2'); // the element the selection is in
    expect(logged).toContain('section[data-legacy-wrapper data-message-author-role=assistant'); // names, plus enum-like values
    expect(logged).not.toContain('INVEST heading text'); // never the chat's text
  });

  it('does not tell the user that an ordinary-looking answer is not a normal answer', () => {
    show(nextChat(), [turn('q', { assistant: null, extra: '<div data-some-new-renderer="1"><p id="x">words</p></div>' })]);
    const why = reason(q('#x'))!;
    expect(why).toMatch(/unfamiliar message layout/);
    expect(why).not.toMatch(/not a normal question or answer/);
    expect(why).toMatch(/may be an answer/);
  });

  it('says so for a turn with more than one answer body, which it will not guess between', () => {
    show(nextChat(), [turn('b', { assistantRenderers: 2 })]);
    expect(reason(q('[data-dil-message-id] p'))).toBe(
      'This turn shows more than one ChatGPT answer to choose from. Pick one first, then try again.',
    );
  });

  it('says a message is still being written, and that messages after it have to wait', () => {
    show(nextChat(), [turn('a'), turn('b', { state: 'in_progress' }), turn('c')]);
    const renderers = Array.from(document.querySelectorAll('[data-dil-message-id] p'));
    expect(reason(renderers[1]!)).toMatch(/still being written/);
    expect(reason(renderers[2]!)).toMatch(/messages above this one are still being written/);
    expect(reason(renderers[0]!)).toBeNull(); // the one before it is fine
  });

  it('says a selection outside the chat is not a message', () => {
    const doc = show(nextChat(), [turn('a')]);
    const sidebar = doc.createElement('div');
    sidebar.id = 'sidebar';
    doc.body.appendChild(sidebar);
    expect(reason(sidebar)).toMatch(/not part of a chat message/);
  });

  it('says to open a saved chat when the page has no chat id', () => {
    loadDom('<div id="home">Where should we begin?</div>', '/');
    expect(reason(document.querySelector('#home') as unknown as Node)).toMatch(/Open a saved chat/);
  });

  it('says it cannot tell which chat this is while the page and the URL disagree', () => {
    const chat = nextChat();
    const own = '<div data-chatgpt-selection-conversation-id="some-other-chat"></div>';
    loadDom(`<div data-thread-find-target="conversation">${turn('a').replace('<p>', own + '<p>')}</div>`, `/c/${chat}`);
    expect(reason(document.querySelector('[data-dil-message-id] p') as unknown as Node)).toMatch(/which chat/);
  });
});

describe('chatgptAdapter: switching chats in the sidebar (B4)', () => {
  // After a sidebar switch the previous chat's tree can stay mounted (hidden) while the new one is
  // shown. Only the tree that belongs to the URL's chat may be read, and a stale one must never
  // veto it. The first version required EVERY marker in the whole document to agree with the URL,
  // so one leftover element made the adapter refuse to read until the page was reloaded.
  const marker = (id: string) => `<div data-chatgpt-selection-conversation-id="${id}"></div>`;
  const marked = (turnHtml: string, id: string) => turnHtml.replace('<p>', marker(id) + '<p>');
  const root = (inner: string, hidden = false) => `<div data-thread-find-target="conversation"${hidden ? ' hidden=""' : ''}>${inner}</div>`;
  const page = (chat: string, html: string) => loadDom(html, `/c/${chat}`);
  const stale = () => root(marked(turn('old1'), 'old-chat') + marked(turn('old2'), 'old-chat'), true);

  it('reads the live chat while the previous chat is still mounted, hidden, before it in the page', () => {
    const chat = nextChat();
    page(chat, stale() + root(marked(turn('a'), chat) + marked(turn('b'), chat)));
    const messages = adapter.getAllMessages();
    expect(messages).toHaveLength(4);
    expect(messages.every((m) => m.element.closest('[hidden]') === null)).toBe(true);
    // The tree the indexer watches is the live one, not the first one in the document.
    expect(adapter.getTranscriptRoot()!.querySelector('[data-turn-key="a"]')).not.toBeNull();
  });

  it('reads the live chat when the previous chat is mounted after it', () => {
    const chat = nextChat();
    page(chat, root(marked(turn('a'), chat)) + stale());
    expect(adapter.getAllMessages()).toHaveLength(2);
  });

  it('ignores a leftover marker that is outside the conversation altogether (a sidebar entry, a preview)', () => {
    const chat = nextChat();
    page(chat, `<div id="sidebar">${marker('old-chat')}</div>` + root(marked(turn('a'), chat)));
    expect(adapter.getAllMessages()).toHaveLength(2);
  });

  it('keeps one numbering for the chat whether or not the stale tree is there', () => {
    const chat = nextChat();
    page(chat, root(marked(turn('a'), chat) + marked(turn('b'), chat)));
    const alone = adapter.getAllMessages().map((m) => m.id);
    page(chat, stale() + root(marked(turn('a'), chat) + marked(turn('b'), chat)));
    expect(adapter.getAllMessages().map((m) => m.id)).toEqual(alone);
  });

  it('waits while only the previous chat is on screen, then recovers by itself (nothing is latched)', () => {
    const chat = nextChat();
    page(chat, stale()); // the URL has changed, the page has not caught up
    expect(adapter.getAllMessages()).toEqual([]);
    expect(adapter.getIndexGeneration?.()).toBeNull();
    expect(adapter.explainBlockedReason!(document.querySelector('[data-dil-message-id] p') as unknown as Node)).toMatch(/which chat/);

    page(chat, root(marked(turn('a'), chat))); // it catches up
    expect(adapter.getAllMessages()).toHaveLength(2);
    expect(adapter.getIndexGeneration?.()).not.toBeNull();
    expect(adapter.explainBlockedReason!(document.querySelector('[data-dil-message-id] p') as unknown as Node)).toBeNull();
  });

  it('still refuses a single tree that mixes the old chat and the new one (a half-finished render)', () => {
    const chat = nextChat();
    page(chat, root(marked(turn('old1'), 'old-chat') + marked(turn('a'), chat)));
    expect(adapter.getAllMessages()).toEqual([]);
  });

  it('says why it is waiting, once, with structure only, so a stuck state can be diagnosed', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    try {
      const chat = nextChat();
      page(chat, stale());
      adapter.getAllMessages();
      adapter.getAllMessages();
      adapter.getAllMessages();
      const mine = info.mock.calls.filter((c) => String(c[0]).includes('waiting'));
      expect(mine).toHaveLength(1); // not once per call
      const logged = JSON.stringify(mine);
      expect(logged).toContain('old-chat'); // which chat the page still shows
      expect(logged).not.toContain('answer old1'); // never the chat's text
    } finally {
      info.mockRestore();
    }
  });
});

describe('chatgptAdapter: ids always satisfy the position contract', () => {
  it('only ever produces decimal-integer ids', () => {
    const chat = nextChat();
    show(chat, ['a', 'b', 'c'].map((i) => turn(i)));
    for (const m of adapter.getAllMessages()) expect(m.id).toMatch(/^\d{1,9}$/);
    show(chat, ['x', 'y'].map((i) => turn(i)));
    const hit = adapter.getMessageForNode(document.querySelector('[data-dil-message-id]')!);
    expect(hit!.id).toMatch(/^\d{1,9}$/);
  });
});

// Captured 2026-12-08 from a throwaway chat ("What's the boiling point of water at 2000 m altitude?
// Cite a source."), the layout ChatGPT served after its December change: the answer sits inside
// [data-chatgpt-assistant-response] > [data-response-body]. One web citation pill (a popover trigger
// holding a [data-pill]) and one plain link, which is ALSO a popover trigger, without a pill.
describe('chatgptAdapter on the citations fixture (2026-12 layout)', () => {
  const html = readFileSync(resolve(__dirname, '../../fixtures/chatgpt-citations.html'), 'utf8');
  const chat = '6b144b75-c254-83ec-b650-d8e87847e6da'; // the id the fixture itself carries
  const ANSWER = '[data-markdown-text-style="assistant-message"]';

  function read() {
    const doc = loadDom(html, `/c/${chat}`);
    const messages = adapter.getAllMessages();
    return { doc, messages, question: messages[0]!, answer: messages[1]! };
  }

  it('finds one question and one answer, through the existing anchors, inside the new wrappers', () => {
    const { messages, answer } = read();
    expect(ids(messages)).toEqual(['10000', '10001']);
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(answer.element.matches(ANSWER)).toBe(true);
    expect(answer.element.closest('[data-response-body]')).not.toBeNull();
    expect(answer.element.closest('[data-chatgpt-assistant-response]')).not.toBeNull();
  });

  it('reads the question without the "You said:" label', () => {
    const { question } = read();
    expect(adapter.getMessageContent(question.element)).toBe("What's the boiling point of water at 2000 m altitude? Cite a source.");
  });

  it('drops the citation pill and keeps the sentence before it and the plain link', () => {
    const { answer } = read();
    for (const text of [adapter.getMessageContent(answer.element), adapter.getMessageText(answer.element)]) {
      expect(text).toContain("atmospheric pressure is 79.50 kPa and water's boiling temperature is 93.3°C.");
      expect(text).not.toContain('ceng.tu.edu.iq');
      expect(text).toContain('You can also refer to this independent source: Boiling point of water by altitude – Reference table');
      expect(text).not.toMatch(/ChatGPT said|You said/);
    }
  });

  it('drops the pill from the paragraph around a highlight in that sentence too', async () => {
    const { doc } = read();
    const { blockElementText } = await import('./chatgptBlocks');
    const pill = doc.querySelector('[data-pill]')!;
    const paragraph = pill.closest('p')!;
    const text = blockElementText(paragraph);
    expect(text.endsWith("water's boiling temperature is 93.3°C.")).toBe(true);
    expect(text).not.toContain('ceng.tu.edu.iq');
  });

  // Accounting: the only words of the answer the reader leaves out are the pill's (and ChatGPT's own
  // copy-exclusions). New chrome in this layout would show up here as a missing word, or as an extra one.
  it('leaves out exactly the pill text, nothing else', () => {
    const { answer } = read();
    const words = (s: string) => s.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 0);
    const clone = answer.element.cloneNode(true) as Element;
    clone.querySelectorAll('[data-markdown-copy="exclude"], svg, button').forEach((n) => n.remove());
    // The capture has no whitespace between blocks ("level.Why"): a space at every element boundary.
    clone.querySelectorAll('*').forEach((n) => n.after(' '));
    const kept = new Set(words(adapter.getMessageContent(answer.element)));
    const missing = words(clone.textContent ?? '').filter((w) => !kept.has(w));
    expect(missing).toEqual(words(answer.element.querySelector('[data-pill]')!.textContent ?? ''));
    expect(missing.length).toBeGreaterThan(0);
  });
});

// fixtures/chatgpt-code-math-table.html (throwaway chat, 2026-12-08): an answer with an interactive
// "learning block" widget, `[data-client-defined-widget]`, between "The roots are calculated using the
// quadratic formula:" and "Where:". The widget's first row IS the quadratic formula (static); the rest
// is live state (caption lines with the discriminant and roots for the current slider values), three
// sliders labelled a, b, c, a chart and a "Give feedback" button.
describe('chatgptAdapter on the interactive-widget fixture (2026-12 layout)', () => {
  const html = readFileSync(resolve(__dirname, '../../fixtures/chatgpt-code-math-table.html'), 'utf8');
  const chat = '6b17db6d-5608-83e8-b1ce-e12641164693'; // the id the fixture itself carries
  const WIDGET = '[data-client-defined-widget="learning_block"]';
  const QUADRATIC = '$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$';

  function read() {
    const doc = loadDom(html, `/c/${chat}`);
    const messages = adapter.getAllMessages();
    return { doc, messages, answer: messages[1]! };
  }

  it('reads no live widget text: caption values, slider labels, feedback button', async () => {
    const { answer } = read();
    const { WIDGET_PLACEHOLDER } = await import('./chatgptBlocks');
    for (const text of [adapter.getMessageContent(answer.element), adapter.getMessageText(answer.element)]) {
      expect(text).not.toContain('Positive discriminant');
      expect(text).not.toContain('b^2-4ac=1>0');
      expect(text).not.toContain('x_1=1');
      expect(text).not.toContain('Give feedback');
      expect(text).toContain(WIDGET_PLACEHOLDER);
    }
  });

  // The same attribute wraps every code block here (`="code_block"`); those must still be read as code.
  it('still reads the code blocks, which ChatGPT wraps in a code_block "widget"', () => {
    const { doc, answer } = read();
    expect(doc.querySelectorAll('[data-client-defined-widget="code_block"] [data-code-block]').length).toBe(3);
    const text = adapter.getMessageContent(answer.element);
    expect(text).toContain('def quadratic_roots(a, b, c):\n    if a == 0:');
    expect(text).toContain('print(quadratic_roots(1, -3, 2))');
  });

  it('keeps the widget formula, the sentence before the widget and "Where:" after it, in that order', async () => {
    const { answer } = read();
    const { WIDGET_PLACEHOLDER } = await import('./chatgptBlocks');
    const text = adapter.getMessageContent(answer.element);
    const before = text.indexOf('The roots are calculated using the quadratic formula');
    const formula = text.indexOf(QUADRATIC);
    const placeholder = text.indexOf(WIDGET_PLACEHOLDER);
    const after = text.indexOf('Where:');
    expect(before).toBeGreaterThanOrEqual(0);
    expect([before < formula, formula < placeholder, placeholder < after]).toEqual([true, true, true]);
    // Formulas outside the widget are untouched (the display formula above it, the inline ones after).
    expect(text).toContain('$$ax^2+bx+c=0,\\quad a\\neq 0$$');
    expect(text).toContain('$D=b^2-4ac$');
  });

  // Accounting: every word of the answer that is missing from what we read is inside the widget, and
  // every word of the widget we DO read is its formula. A word lost outside the widget fails here.
  it('loses no words outside the widget, and reads only its formula from inside it', () => {
    const { answer } = read();
    const words = (s: string) => s.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 0);
    const textWords = (el: Element) => {
      const clone = el.cloneNode(true) as Element;
      clone.querySelectorAll('[data-markdown-copy="exclude"], svg, button, .katex-html, .katex-mathml math > semantics > *:not(annotation)').forEach((n) => n.remove());
      clone.querySelectorAll('*').forEach((n) => n.after(' '));
      return words(clone.textContent ?? '');
    };
    const kept = new Set(words(adapter.getMessageContent(answer.element)));
    const widget = answer.element.querySelector(WIDGET)!;
    const outside = answer.element.cloneNode(true) as Element;
    outside.querySelector(WIDGET)!.remove();
    expect(textWords(outside).filter((w) => !kept.has(w))).toEqual([]);
    // Inside the widget, the live parts are not read at all.
    expect(kept.has('Positive')).toBe(false);
    expect(kept.has('feedback')).toBe(false);
    expect(textWords(widget).length).toBeGreaterThan(0);
  });

  it('a highlight in the widget formula is explained, with the formula as its paragraph', () => {
    const { doc, answer } = read();
    const k = doc.querySelector(`${WIDGET} [role="math"] .katex`)!;
    const node = (k.querySelector('.katex-html') ?? k) as unknown as Node;
    expect(adapter.getMessageForNode(node)?.id).toBe(answer.id);
    const range = { commonAncestorContainer: node, startContainer: node, toString: () => 'x = -b ± …' } as unknown as Range;
    expect(adapter.getParagraphAround(range)).toBe(QUADRATIC);
  });

  it('a highlight in the live part of the widget is refused, with a reason', () => {
    const { doc } = read();
    const caption = Array.from(doc.querySelectorAll('[data-learning-block-caption-line]')).find((c) => /Positive/.test(c.textContent ?? ''))!;
    const node = caption.firstChild as unknown as Node;
    expect(adapter.getMessageForNode(node)).toBeNull();
    expect(adapter.explainBlockedReason!(node)).toMatch(/interactive/);
  });
});

// A brand-new chat, before any reload (fixtures/chatgpt-new-chat.html, throwaway chat, 2026-12-08):
// the URL already says /c/<real id>, but every id in the conversation tree is a temporary one,
// `local-chatgpt:<uuid>`, and nothing on the page ties the two together until the page is reloaded.
// The rule: such a tree names ITSELF. Its rows and its numbering are filed under its own temporary
// id, never under the URL's, so whatever the URL says (even another chat, mid-switch) the index of
// that tree only ever holds that tree's text.
describe('chatgptAdapter: a brand-new chat whose tree has only a temporary id', () => {
  const html = readFileSync(resolve(__dirname, '../../fixtures/chatgpt-new-chat.html'), 'utf8');
  const TEMP = 'f928dd30-6f8d-45b1-8b98-cd1b4577eb36'; // the uuid in the fixture's local-chatgpt: id
  const marker = (id: string) => `<div data-chatgpt-selection-conversation-id="${id}"></div>`;
  const marked = (turnHtml: string, id: string) => turnHtml.replace('<p>', marker(id) + '<p>');
  const root = (inner: string, hidden = false) => `<div data-thread-find-target="conversation"${hidden ? ' hidden=""' : ''}>${inner}</div>`;
  const local = (uuid: string) => `local-chatgpt:${uuid}`;

  it('reads the fixture, filed under its own temporary id, while the URL shows the real one', () => {
    loadDom(html, '/c/6b17ffff-0000-83e8-0000-000000000000');
    const messages = adapter.getAllMessages();
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(adapter.getConversationId()).toBe(`local-${TEMP}~${adapter.pageLoadToken}`);
    expect(adapter.getIndexGeneration?.()).not.toBeNull();
    const p = messages[1]!.element.querySelector('p') as unknown as Node;
    expect(adapter.explainBlockedReason!(p)).toBeNull();
    expect(adapter.getMessageForNode(p)?.id).toBe(messages[1]!.id);
  });

  it('reads it before the URL has a chat id too', () => {
    loadDom(html, '/');
    expect(adapter.getAllMessages()).toHaveLength(2);
    expect(adapter.getConversationId()).toBe(`local-${TEMP}~${adapter.pageLoadToken}`);
  });

  // The race the binding idea had to rule out: the URL has moved on to another chat (a sidebar click)
  // while the page still shows the new chat. Nothing of the new chat may be filed under the other one.
  it('never files the new chat under the URL\'s chat when the URL has moved on to another chat', () => {
    const other = nextChat();
    loadDom(root(marked(turn('n1'), local('aaaa-1111'))), `/c/${other}`);
    expect(adapter.getConversationId()).toBe(`local-aaaa-1111~${adapter.pageLoadToken}`);
    expect(adapter.getConversationId()).not.toContain(other);
    expect(adapter.getAllMessages()).toHaveLength(2);
    // ...and once the other chat's own tree arrives, that tree is read as that chat, the new chat's
    // leftover tree is ignored.
    loadDom(root(marked(turn('n1'), local('aaaa-1111')), true) + root(marked(turn('o1'), other)), `/c/${other}`);
    expect(adapter.getConversationId()).toBe(`${other}~${adapter.pageLoadToken}`);
    const read = adapter.getAllMessages();
    expect(read).toHaveLength(2);
    expect(read.every((m) => m.element.closest('[hidden]') === null)).toBe(true);
  });

  it('gives each temporary id its own numbering: two new chats in one page load never share rows', () => {
    loadDom(root(marked(turn('x1'), local('bbbb-1'))), '/');
    const first = adapter.getConversationId();
    loadDom(root(marked(turn('y1'), local('bbbb-2'))), '/');
    expect(adapter.getConversationId()).not.toBe(first);
  });

  it('refuses a tree that mixes a temporary id with any other id (a tree being replaced), and says to reload', () => {
    const chat = nextChat();
    loadDom(root(marked(turn('m1'), local('cccc-1')) + marked(turn('m2'), chat)), `/c/${chat}`);
    expect(adapter.getAllMessages()).toEqual([]);
    expect(adapter.getConversationId()).toBe(`${chat}~${adapter.pageLoadToken}`); // the URL's: nothing is filed under it
    expect(adapter.explainBlockedReason!(document.querySelector('[data-dil-message-id] p') as unknown as Node)).toMatch(/reload the page once/i);
  });

  it('refuses two trees that each have a temporary id (which one is on screen is unknown), and says to reload', () => {
    loadDom(root(marked(turn('t1'), local('dddd-1'))) + root(marked(turn('t2'), local('dddd-2'))), '/c/some-chat');
    expect(adapter.getAllMessages()).toEqual([]);
    expect(adapter.explainBlockedReason!(document.querySelector('[data-dil-message-id] p') as unknown as Node)).toMatch(/reload the page once/i);
  });

  it('a temporary id outside every conversation tree (a sidebar entry) names nothing', () => {
    const chat = nextChat();
    loadDom(`<nav>${marker(local('eeee-1'))}</nav>` + root(marked(turn('r1'), chat)), `/c/${chat}`);
    expect(adapter.getConversationId()).toBe(`${chat}~${adapter.pageLoadToken}`);
    expect(adapter.getAllMessages()).toHaveLength(2);
  });

  it('after a reload the same chat carries its real id and is read under it', () => {
    const real = nextChat();
    loadDom(html.split(local(TEMP)).join(real), `/c/${real}`);
    expect(adapter.getConversationId()).toBe(`${real}~${adapter.pageLoadToken}`);
    expect(adapter.getAllMessages()).toHaveLength(2);
  });
});

// A highlight that is all one rendered formula is sent as that formula's TeX, written as the reader
// writes it, not as the browser's selection text of its glyphs ("x= \n2a\n−b± …", seen live
// 2026-12-12). Ranges are given as a browser gives them; linkedom's Range cannot set boundaries.
describe('chatgptAdapter.getFormulaHighlight, on the widget fixture', () => {
  const html = readFileSync(resolve(__dirname, '../../fixtures/chatgpt-code-math-table.html'), 'utf8');
  const chat = '6b17db6d-5608-83e8-b1ce-e12641164693';

  function textsIn(el: Element): Text[] {
    const out: Text[] = [];
    const walker = el.ownerDocument.createTreeWalker(el, 4);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n as Text).data.trim()) out.push(n as Text);
    return out;
  }
  /** From the `first`-th to the `last`-th visible glyph run of a formula (the KaTeX HTML the user sees). */
  function glyphs(formula: Element, first: number, last: number): Range {
    const t = textsIn(formula.querySelector('.katex-html')!);
    const end = t[last < 0 ? t.length + last : last]!;
    return { startContainer: t[first]!, startOffset: 0, endContainer: end, endOffset: end.data.length, commonAncestorContainer: formula, toString: () => '' } as unknown as Range;
  }
  const formulaWithTex = (doc: Document, tex: string) =>
    Array.from(doc.querySelectorAll('.katex')).find((k) => k.querySelector('annotation')?.textContent?.trim() === tex)!;

  it('a selection inside the widget\'s formula gives its TeX, as the reader writes it ($$…$$)', () => {
    const doc = loadDom(html, `/c/${chat}`);
    const k = formulaWithTex(doc, 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}');
    expect(adapter.getFormulaHighlight!(glyphs(k, 1, -2))).toBe('$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$');
  });

  it('a display formula gives $$…$$, the same text the message has', () => {
    const doc = loadDom(html, `/c/${chat}`);
    const k = formulaWithTex(doc, 'ax^2+bx+c=0,\\quad a\\neq 0');
    const highlight = adapter.getFormulaHighlight!(glyphs(k, 0, -1))!;
    expect(highlight).toBe('$$ax^2+bx+c=0,\\quad a\\neq 0$$');
    expect(adapter.getMessageContent(adapter.getAllMessages()[1]!.element)).toContain(highlight);
  });

  it('an inline formula gives $…$, and the paragraph around it contains exactly that text', () => {
    const doc = loadDom(html, `/c/${chat}`);
    const k = formulaWithTex(doc, 'D=b^2-4ac');
    const range = glyphs(k, 0, -1);
    const highlight = adapter.getFormulaHighlight!(range);
    expect(highlight).toBe('$D=b^2-4ac$');
    expect(adapter.getParagraphAround(range)).toContain(highlight!);
  });

  it('a selection that also takes words after the formula: the formula as its TeX, the words kept (v12 Task 13; was null)', () => {
    const doc = loadDom(html, `/c/${chat}`);
    const k = formulaWithTex(doc, 'D=b^2-4ac');
    const li = k.closest('li')!;
    const t = textsIn(li);
    const last = t[t.length - 1]!; // " = discriminant", after the formula
    const range = { startContainer: textsIn(k.querySelector('.katex-html')!)[0]!, startOffset: 0, endContainer: last, endOffset: last.data.length, commonAncestorContainer: li, toString: () => '' } as unknown as Range;
    const out = adapter.getFormulaHighlight!(range)!;
    expect(out).toBe('$D=b^2-4ac$ = discriminant');
    expect(adapter.getSelectionText!(range)).toBe(out);
    expect(adapter.getParagraphAround(range)).toContain(out);
  });

  it('word + whole formula + word, and two whole formulas, in one selection', () => {
    const doc = loadDom(html, `/c/${chat}`);
    const k = formulaWithTex(doc, 'D=b^2-4ac');
    const li = k.closest('li')!;
    const answer = li.closest('[data-markdown-text-style="assistant-message"]')!;
    const all = textsIn(answer);
    const at = all.indexOf(textsIn(k)[0]!);
    const before = all[at - 1]!; // the words (or the formula) just before it
    const last = textsIn(li).at(-1)!;
    const range = { startContainer: before, startOffset: 0, endContainer: last, endOffset: last.data.length, commonAncestorContainer: answer, toString: () => '' } as unknown as Range;
    const out = adapter.getFormulaHighlight!(range)!;
    expect(out.split('$D=b^2-4ac$').length - 1).toBe(1);
    expect(out.endsWith('$D=b^2-4ac$ = discriminant')).toBe(true);
    expect(out.length).toBeGreaterThan('$D=b^2-4ac$ = discriminant'.length);
    // Two whole formulas: from the start of the first to the end of the second.
    const a = formulaWithTex(doc, 'ax^2+bx+c=0,\\quad a\\neq 0');
    const common = a.closest('[data-markdown-text-style="assistant-message"]')!;
    const ga = textsIn(a.querySelector('.katex-html')!)[0]!;
    const gk = textsIn(k.querySelector('.katex-html')!);
    const two = { startContainer: ga, startOffset: 0, endContainer: gk[gk.length - 1]!, endOffset: gk[gk.length - 1]!.data.length, commonAncestorContainer: common, toString: () => '' } as unknown as Range;
    const both = adapter.getFormulaHighlight!(two)!;
    expect(both).toContain('$$ax^2+bx+c=0,\\quad a\\neq 0$$');
    expect(both).toContain('$D=b^2-4ac$');
    expect(both).not.toContain('\u2212');
  });
});

// v12 Task 13 (B): does ChatGPT's quote (and highlight) show text its reader leaves out? Yes: a citation
// pill's text came along with the browser's selection text, in the prompt's <highlight> and the popup.
describe('chatgptAdapter: a citation pill is left out of the highlight and the quote (v12 Task 13)', () => {
  const html = readFileSync(resolve(__dirname, '../../fixtures/chatgpt-citations.html'), 'utf8');
  const chat = '6b144b75-c254-83ec-b650-d8e87847e6da';

  it('words + pill + words: no pill text, one word boundary, quote = highlight', () => {
    const doc = loadDom(html, `/c/${chat}`);
    const pill = doc.querySelector('[data-pill]')!;
    const p = pill.closest('p')!;
    const all: Text[] = [];
    const walker = doc.createTreeWalker(p, 4);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n as Text).data.trim()) all.push(n as Text);
    const first = all[0]!;
    const last = all[all.length - 1]!;
    const range = { startContainer: first, startOffset: 0, endContainer: last, endOffset: last.data.length, commonAncestorContainer: p, toString: () => '' } as unknown as Range;
    expect(all.some((t) => t.data.includes('ceng.tu.edu.iq'))).toBe(true); // the pill is inside the selection
    const out = adapter.getFormulaHighlight!(range)!;
    expect(out).not.toContain('ceng.tu.edu.iq');
    expect(out).toContain("water's boiling temperature is 93.3°C.");
    expect(adapter.getSelectionText!(range)).toBe(out);
    expect(adapter.getParagraphAround(range)).toContain(out);
  });

  it('a plain link that is only a popover trigger (no pill) is kept', () => {
    const doc = loadDom(html, `/c/${chat}`);
    const trigger = Array.from(doc.querySelectorAll('[data-d-component="popover-trigger"]')).find((e) => !e.querySelector('[data-pill]'))!;
    const p = trigger.closest('p')!;
    const all: Text[] = [];
    const walker = doc.createTreeWalker(p, 4);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n as Text).data.trim()) all.push(n as Text);
    const range = { startContainer: all[0]!, startOffset: 0, endContainer: all[all.length - 1]!, endOffset: all[all.length - 1]!.data.length, commonAncestorContainer: p, toString: () => '' } as unknown as Range;
    expect(adapter.getFormulaHighlight!(range)).toBeNull(); // nothing to clean: the browser's text is right
  });
});

// v12 Task 13, fix round 1: a cleaned ChatGPT selection keeps its lines (one per block) and the
// whitespace of code; only the pill text goes and each whole formula becomes its TeX.
describe('chatgptAdapter: the cleaned selection keeps its lines (v12 Task 13, fix round 1)', () => {
  const pillHtml = readFileSync(resolve(__dirname, '../../fixtures/chatgpt-citations.html'), 'utf8');
  const mathHtml = readFileSync(resolve(__dirname, '../../fixtures/chatgpt-code-math-table.html'), 'utf8');
  const textsOf = (el: Node): Text[] => {
    const out: Text[] = [];
    const walker = (el.ownerDocument ?? (el as Document)).createTreeWalker(el, 4);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n as Text).data.trim()) out.push(n as Text);
    return out;
  };
  const span = (first: Text, last: Text, common: Node) =>
    ({ startContainer: first, startOffset: 0, endContainer: last, endOffset: last.data.length, commonAncestorContainer: common, toString: () => '' }) as unknown as Range;
  const flat = (s: string) => s.replace(/\s+/g, ' ').trim();

  it('a pill in a paragraph followed by the next paragraph: one line each, only the pill removed', () => {
    const doc = loadDom(pillHtml, '/c/6b144b75-c254-83ec-b650-d8e87847e6da');
    const pill = doc.querySelector('[data-pill]')!;
    const p = pill.closest('p')!;
    const next = p.nextElementSibling!;
    const nextTexts = textsOf(next);
    const common = p.parentElement!;
    const range = span(textsOf(p)[0]!, nextTexts[nextTexts.length - 1]!, common);
    const out = adapter.getFormulaHighlight!(range)!;
    const lines = out.split('\n');
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(out).not.toContain('ceng.tu.edu.iq');
    // With the pill taken out, the lines are the blocks' own text.
    const pillText = flat(pill.closest('[data-d-component="popover-trigger"]')!.textContent ?? '');
    expect(lines[0]).toBe(flat((p.textContent ?? '').replace(pillText, ' ')));
    expect(lines[lines.length - 1]).toBe(flat(next.textContent ?? ''));
    expect(adapter.getSelectionText!(range)).toBe(out);
  });

  it('a pill in a list item followed by the next item', () => {
    const doc = loadDom(
      '<div><ul><li><span>First point </span><span data-d-component="popover-trigger"><span data-pill="">SRCNAME+1</span></span></li><li><span>Second point</span></li></ul></div>',
      '/c/abc',
    );
    const ul = doc.querySelector('ul')!;
    const t = textsOf(ul);
    const out = adapter.getFormulaHighlight!(span(t[0]!, t[t.length - 1]!, ul))!;
    expect(out).toBe('First point\nSecond point');
  });

  it('a whole formula in a list item, then the next item and the one after', () => {
    const doc = loadDom(mathHtml, '/c/6b17db6d-5608-83e8-b1ce-e12641164693');
    const k = Array.from(doc.querySelectorAll('.katex')).find((e) => e.querySelector('annotation')?.textContent?.trim() === 'D=b^2-4ac')!;
    const ul = k.closest('ul')!;
    const t = textsOf(ul);
    const out = adapter.getFormulaHighlight!(span(t[0]!, t[t.length - 1]!, ul))!;
    expect(out.split('\n').length).toBeGreaterThanOrEqual(2);
    expect(out).toContain('$D=b^2-4ac$ = discriminant');
  });

  it('a code block plus a whole formula: the code keeps its lines and indentation', () => {
    const doc = loadDom(mathHtml, '/c/6b17db6d-5608-83e8-b1ce-e12641164693');
    const answer = doc.querySelector('[data-markdown-text-style="assistant-message"]')!;
    const lines = Array.from(answer.querySelectorAll('.cm-content .cm-line')).filter((l) => (l.textContent ?? '').trim());
    expect(lines.length).toBeGreaterThan(2);
    const indented = lines.filter((l) => /^ +\S/.test(l.textContent ?? ''));
    expect(indented.length).toBeGreaterThan(0);
    const codeBlock = lines[0]!.closest('.cm-content')!;
    const codeLines = Array.from(codeBlock.querySelectorAll('.cm-line')).filter((l) => (l.textContent ?? '').trim());
    // From the formula that comes before the code, through the code.
    const all = textsOf(answer);
    const codeTexts = textsOf(codeBlock);
    const before = all.filter((n) => n.parentElement!.closest('.katex') && all.indexOf(n) < all.indexOf(codeTexts[0]!));
    const first = before[0]!;
    const range = span(first, codeTexts[codeTexts.length - 1]!, answer);
    const out = adapter.getFormulaHighlight!(range)!;
    const outLines = out.split('\n');
    // (The saved fixture wraps a few long lines: only a line with no wrap in it can be compared.)
    for (const l of codeLines.filter((c) => !(c.textContent ?? '').includes('\n'))) {
      const want = (l.textContent ?? '').replace(/\s+$/, '');
      expect(outLines).toContain(want);
    }
    expect(out).toContain('$');
  });
});


// v12 Task 13, fix round 2 (Batch C live, 2026-12-22): a selection across blocks gave a raw-text
// <paragraph>; a code block's header (Python, Run) came into the highlight; a blank code line was lost.
describe('chatgptAdapter: a selection across blocks (v12 Task 13, fix round 2)', () => {
  const pillHtml = readFileSync(resolve(__dirname, '../../fixtures/chatgpt-citations.html'), 'utf8');
  const mathHtml = readFileSync(resolve(__dirname, '../../fixtures/chatgpt-code-math-table.html'), 'utf8');
  const textsOf = (el: Node): Text[] => {
    const out: Text[] = [];
    const walker = (el.ownerDocument ?? (el as Document)).createTreeWalker(el, 4);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n as Text).data.trim()) out.push(n as Text);
    return out;
  };
  const span = (first: Text, last: Text, common: Node) =>
    ({ startContainer: first, startOffset: 0, endContainer: last, endOffset: last.data.length, commonAncestorContainer: common, toString: () => 'RAW\nTEXT' }) as unknown as Range;

  // The real CodeMirror shape: a header (excluded chrome), then lines; a blank line is `<div class="cm-line"><br></div>`.
  const CODE =
    '<div data-markdown-text-style="assistant-message"><p>Intro words</p>' +
    '<div data-code-block="true"><div data-markdown-copy="exclude"><div>Python</div><button>Run</button></div>' +
    '<div class="cm-content"><div class="cm-line">def f(x):</div><div class="cm-line">    a = 1</div><div class="cm-line"><br></div><div class="cm-line">    return a</div></div></div>' +
    '<p>After the code</p></div>';

  it('<paragraph> across a pill into the next paragraph: no pill text, a line break between', () => {
    const doc = loadDom(pillHtml, '/c/6b144b75-c254-83ec-b650-d8e87847e6da');
    const p = doc.querySelector('[data-pill]')!.closest('p')!;
    const next = p.nextElementSibling!;
    const nt = textsOf(next);
    const range = span(textsOf(p)[0]!, nt[nt.length - 1]!, p.parentElement!);
    const para = adapter.getParagraphAround(range);
    expect(para).not.toContain('ceng.tu.edu.iq');
    expect(para).not.toContain('RAW');
    expect(para.split('\n').length).toBeGreaterThanOrEqual(2);
    expect(para).toBe(adapter.getSelectionText!(range));
  });

  it('<paragraph> from a formula through a code block: the formula as TeX, the code on its own lines', () => {
    const doc = loadDom(mathHtml, '/c/6b17db6d-5608-83e8-b1ce-e12641164693');
    const answer = doc.querySelector('[data-markdown-text-style="assistant-message"]')!;
    const all = textsOf(answer);
    const codeBlock = answer.querySelector('[data-code-block]')!;
    const codeTexts = textsOf(codeBlock);
    const first = all.find((n) => n.parentElement!.closest('.katex') && all.indexOf(n) < all.indexOf(codeTexts[0]!))!;
    const range = span(first, codeTexts[codeTexts.length - 1]!, answer);
    const para = adapter.getParagraphAround(range);
    expect(para).toContain('$');
    expect(para).not.toMatch(/^(Python|Run)$/m);
    expect(para.split('\n').length).toBeGreaterThan(3);
  });

  it('highlight and paragraph over a code block leave out the header and keep the blank line', () => {
    const doc = loadDom(CODE, '/c/abc');
    const answer = doc.querySelector('[data-markdown-text-style="assistant-message"]')!;
    const all = textsOf(answer);
    const range = span(all.find((t) => t.data === 'Intro words')!, all.find((t) => t.data === 'After the code')!, answer);
    const want = 'Intro words\ndef f(x):\n    a = 1\n\n    return a\nAfter the code';
    expect(adapter.getFormulaHighlight!(range)).toBe(want);
    expect(adapter.getParagraphAround(range)).toBe(want);
  });

  it('a selection that starts inside the header drops the label and the Run button', () => {
    const doc = loadDom(CODE, '/c/abc');
    const answer = doc.querySelector('[data-markdown-text-style="assistant-message"]')!;
    const all = textsOf(answer);
    const range = span(all.find((t) => t.data === 'Python')!, all.find((t) => t.data === '    return a')!, answer);
    expect(adapter.getFormulaHighlight!(range)).toBe('def f(x):\n    a = 1\n\n    return a');
  });

  it('a selection inside one block keeps its paragraph exactly as before', () => {
    const doc = loadDom(CODE, '/c/abc');
    const p = doc.querySelector('p')!;
    const t = textsOf(p)[0]!;
    const range = { startContainer: t, startOffset: 0, endContainer: t, endOffset: 5, commonAncestorContainer: t, toString: () => 'Intro' } as unknown as Range;
    expect(adapter.getParagraphAround(range)).toBe('Intro words');
  });
});

describe('chatgptAdapter: the learning widget in a cross-block selection (fix round 3)', () => {
  const mathHtml = readFileSync(resolve(__dirname, '../../fixtures/chatgpt-code-math-table.html'), 'utf8');
  it('no caption, slider or button text reaches <paragraph> or <highlight>; the widget formula stays as TeX', () => {
    const doc = loadDom(mathHtml, '/c/6b17db6d-5608-83e8-b1ce-e12641164693');
    const answer = doc.querySelector('[data-markdown-text-style="assistant-message"]')!;
    const all: Text[] = [];
    const walker = doc.createTreeWalker(answer, 4);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n as Text).data.trim()) all.push(n as Text);
    const range = { startContainer: all[0]!, startOffset: 0, endContainer: all.at(-1)!, endOffset: all.at(-1)!.data.length, commonAncestorContainer: answer, toString: () => '' } as unknown as Range;
    for (const out of [adapter.getParagraphAround(range), adapter.getFormulaHighlight!(range)!]) {
      expect(out).not.toContain('Positive discriminant');
      expect(out).not.toContain('Give feedback');
      expect(out).not.toContain('b^2-4ac=1>0');
      expect(out).not.toContain('x_1=1');
      expect(out).not.toMatch(/^\$\$[abc]\$\$$/m);
      expect(out).toContain('$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$');
    }
  });
});

describe('chatgptAdapter: plain multi-block selections and code gaps (fix round 3)', () => {
  const textsOf = (el: Node): Text[] => {
    const out: Text[] = [];
    const walker = (el.ownerDocument ?? (el as Document)).createTreeWalker(el, 4);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n as Text).data.trim()) out.push(n as Text);
    return out;
  };
  const span = (first: Text, last: Text, common: Node) =>
    ({ startContainer: first, startOffset: 0, endContainer: last, endOffset: last.data.length, commonAncestorContainer: common, toString: () => 'RAW TEXT' }) as unknown as Range;

  it('two plain paragraphs (no pill, no formula): the paragraph keeps one line each', () => {
    const doc = loadDom('<div data-markdown-text-style="assistant-message"><p>First para</p><p>Second para</p></div>', '/c/abc');
    const a = doc.querySelector('[data-markdown-text-style="assistant-message"]')!;
    const t = textsOf(a);
    expect(adapter.getParagraphAround(span(t[0]!, t[1]!, a))).toBe('First para\nSecond para');
  });

  it('a gap between selected code lines is marked, in the highlight and the paragraph', () => {
    const doc = loadDom(
      '<div data-markdown-text-style="assistant-message"><p>Intro</p><div data-code-block="true"><div data-markdown-copy="exclude"><div>Python</div></div>' +
        '<div class="cm-content"><div class="cm-line">line1</div><div class="cm-line">line2</div><div class="cm-gap" style="height: 10340px"></div><div class="cm-line">line900</div></div></div><p>After</p></div>',
      '/c/abc',
    );
    const a = doc.querySelector('[data-markdown-text-style="assistant-message"]')!;
    const t = textsOf(a);
    const range = span(t.find((x) => x.data === 'Intro')!, t.find((x) => x.data === 'After')!, a);
    const want = 'Intro\nline1\nline2\n[… code not on the page …]\nline900\nAfter';
    expect(adapter.getFormulaHighlight!(range)).toBe(want);
    expect(adapter.getParagraphAround(range)).toBe(want);
  });

  it('a code-only selection over a gap (no pill, no formula) is still marked in the highlight', () => {
    const doc = loadDom(
      '<div data-markdown-text-style="assistant-message"><div data-code-block="true">' +
        '<div class="cm-content"><div class="cm-line">line1</div><div class="cm-gap" style="height: 500px"></div><div class="cm-line">line900</div></div></div></div>',
      '/c/abc',
    );
    const a = doc.querySelector('[data-markdown-text-style="assistant-message"]')!;
    const t = textsOf(a);
    const range = span(t[0]!, t[1]!, a);
    expect(adapter.getFormulaHighlight!(range)).toBe('line1\n[… code not on the page …]\nline900');
    expect(adapter.getSelectionText!(range)).toContain('code not on the page');
  });
});

// v12 Task 15 (M-b): the markers the reader writes for code it could not read are named, so the search
// query can leave them out.
describe('chatgptAdapter.readerMarkers', () => {
  it('names every code marker the reader writes', async () => {
    const blocks = await import('./chatgptBlocks');
    expect(adapter.readerMarkers).toEqual(
      expect.arrayContaining([
        blocks.CODE_ABOVE_NOT_ON_PAGE,
        blocks.CODE_BELOW_NOT_ON_PAGE,
        blocks.CODE_BETWEEN_NOT_ON_PAGE,
        blocks.PARTIAL_CODE_PLACEHOLDER,
      ]),
    );
  });
});
