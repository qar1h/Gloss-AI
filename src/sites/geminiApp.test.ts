// The Gemini app adapter (v11 T3b), checked against the real fixtures and against hand-built pages
// that finish, regenerate, edit, switch chats and disagree with the URL, as probe 3 saw them.
// Each test gets a fresh copy of the module: the numbering lives in module state for a page load.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseHTML } from 'linkedom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SiteAdapter } from './types';

// Every optional hook is implemented by this adapter.
let adapter: Required<SiteAdapter>;
let CHANGED_EARLIER_NOTE = '';

beforeEach(async () => {
  vi.resetModules();
  loadDom('<div></div>', '/app');
  const module = await import('./geminiApp');
  adapter = module.geminiAppAdapter as Required<SiteAdapter>;
  CHANGED_EARLIER_NOTE = module.CHANGED_EARLIER_NOTE;
});

function loadDom(bodyHtml: string, pathname: string): Document {
  const { document } = parseHTML(`<!doctype html><html><body>${bodyHtml}</body></html>`);
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = document;
  g.location = { pathname };
  return document as unknown as Document;
}

const SCROLLER = (inner: string) => `<infinite-scroller data-test-id="chat-history-container" class="chat-history">${inner}</infinite-scroller>`;
/** The page always has a second, empty scroller; put it first so position can never be what picks the root. */
const page = (turnsHtml: string) => SCROLLER('') + SCROLLER(turnsHtml);

function fixture(name: string): string {
  const html = readFileSync(resolve(__dirname, '../../fixtures', `gemini-app-${name}.html`), 'utf8');
  return html.includes('<infinite-scroller') ? SCROLLER('') + html : page(html);
}

const FIXTURE_CHAT: Record<string, string> = {
  'three-turns': '98a367e48f8c978e',
  sources: '3e3edf7e18a12756',
  stopped: '069112a59ddc2c5d',
  streaming: '71dda3e6f06ae638',
  math: '969d0dd5cf08db09',
  prose: 'f4c5c9a26a0dfa86',
  'ran-code': 'e825bbef27c49add',
  code: '7a6fef3f59a9e585',
  table: '8f586997a59a651d',
  attachment: 'f40e0806e85c8fac',
  'image-gen': '07640dc5926f09f2',
};
const showFixture = (name: string, path = `/app/${FIXTURE_CHAT[name]}`) => loadDom(fixture(name), path);

let chatCounter = 0;
const nextChat = () => `c0ffee${(++chatCounter).toString(16).padStart(10, '0')}`;

const jslog = (turnId: string, chat: string) =>
  `188576;track:impression,attention;BardVeMetadataKey:${btoa(JSON.stringify([[`r_${turnId}`, `c_${chat}`, null, `rc_${turnId}`]]))}`;

interface TurnOptions {
  finished?: boolean;
  pending?: boolean;
  question?: string;
  answer?: string;
  info?: string;
  /** Another chat's id in this turn's jslog (a page that disagrees with the URL). */
  chatInJslog?: string;
  noId?: boolean;
  /** No `response-footer` element at all (finding 3: the finish signal must not be inferred without it). */
  noFooter?: boolean;
}

function turn(id: string, chat: string, o: TurnOptions = {}): string {
  const q = o.question ?? `question ${id}`;
  const a = o.answer ?? `answer ${id}`;
  const info = o.info ? `<response-info-line><div class="info-content"><span>${o.info}</span></div></response-info-line>` : '';
  return (
    `<div class="conversation-container"${o.noId ? '' : ` id="${id}"`}>` +
    `<user-query><div class="query-text"><h5 class="cdk-visually-hidden">You said ${q}</h5><p class="query-text-line">${q}</p></div></user-query>` +
    `<model-response><response-container jslog="${jslog(id, o.chatInJslog ?? chat)}"><div class="response-content">` +
    `<message-content><div class="markdown markdown-main-panel"><p${o.pending ? ' class="pending"' : ''}>${a}</p></div></message-content>` +
    (o.noFooter ? info : `<div class="response-footer gap${o.finished === false ? '' : ' complete'}">${info}</div>`) +
    `</div></response-container></model-response></div>`
  );
}

/** Shows the page and lets the adapter see it, as its own watcher does on every change of the list. */
function show(chat: string, turns: string[], path = `/app/${chat}`): Document {
  const doc = loadDom(page(turns.join('')), path);
  adapter.getAllMessages();
  return doc;
}

const ids = (messages: { id: string }[]) => messages.map((m) => m.id);
const P = (slot: number, role: 'user' | 'assistant') => String(slot * 2 + (role === 'assistant' ? 1 : 0));

describe('getConversationId: /app/<hex> anywhere in the path', () => {
  it('reads a normal chat and a second account\'s chat; is null for a new chat and for other pages', () => {
    const cases: [string, string | null][] = [
      ['/app/71dda3e6f06ae638', '71dda3e6f06ae638'],
      ['/u/1/app/71dda3e6f06ae638', '71dda3e6f06ae638'], // inferred from the two seen shapes
      ['/app/71dda3e6f06ae638/', '71dda3e6f06ae638'],
      ['/app/71DDA3E6F06AE638', '71dda3e6f06ae638'],
      ['/app', null], // a brand-new chat has no id until its first message
      ['/u/1/app', null],
      ['/', null],
      ['/gem/some-gem', null], // Gems are unseen: do nothing
      ['/notapp/71dda3e6f06ae638', null],
    ];
    for (const [path, expected] of cases) {
      loadDom('', path);
      const id = adapter.getConversationId();
      if (expected === null) expect(id, path).toBeNull();
      else expect(id, path).toMatch(new RegExp(`^${expected}~[a-z0-9]+$`)); // namespaced by page load
    }
  });

  it('gives the same id for the whole page load', () => {
    loadDom('', '/app/71dda3e6f06ae638');
    const first = adapter.getConversationId();
    loadDom('', '/app/71dda3e6f06ae638');
    expect(adapter.getConversationId()).toBe(first);
  });

  it('names its page-load token, the one its rows are filed under (the lock protects exactly them)', () => {
    loadDom('', '/app/71dda3e6f06ae638');
    expect(adapter.pageLoadToken).toBeTruthy();
    expect(adapter.getConversationId()).toBe(`71dda3e6f06ae638~${adapter.pageLoadToken}`);
  });
});

describe('the real three-turn fixture', () => {
  it('numbers the messages from the base slot, user then answer, in chat order', () => {
    showFixture('three-turns');
    const messages = adapter.getAllMessages();
    expect(ids(messages)).toEqual(['10000', '10001', '10002', '10003', '10004', '10005']);
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant', 'user', 'assistant']);
    expect(messages[0]!.element.tagName.toLowerCase()).toBe('user-query');
    expect(messages[1]!.element.tagName.toLowerCase()).toBe('model-response');
  });

  it('reads content through the reader: the question once, without its hidden label', () => {
    showFixture('three-turns');
    const [q0, a0] = adapter.getAllMessages();
    expect(adapter.getMessageContent(q0!.element)).toBe('Hi');
    expect(adapter.getMessageContent(a0!.element)).toBe('Hey! How can I help you today?');
    expect(adapter.getMessageText(a0!.element)).not.toMatch(/\n/);
  });

  it('finds an answer\'s question in its own turn, and the messages before it', () => {
    showFixture('three-turns');
    expect(adapter.getUserQuestionFor('10005')).toEqual({ message: { id: '10004', role: 'user', text: 'what day is it' }, status: 'found' });
    const recent = adapter.getRecentMessages('10004', 2);
    expect(ids(recent.messages)).toEqual(['10002', '10003']);
    expect(recent.endsAtGap).toBe(false);
    expect(adapter.getRecentMessages('10001', 3).endsAtGap).toBe(true); // older history may not be loaded
  });

  it('knows the last message (the page keeps every turn and always shows the newest)', () => {
    showFixture('three-turns');
    expect(adapter.getLastMessagePosition()).toBe(10005);
  });

  it('does not know the chat length: positions start at 10000, and nothing marks the top of the chat', () => {
    showFixture('three-turns');
    expect(adapter.getLastMessagePosition()).toBe(10005); // a position, never a count
    expect(adapter.getChatLength()).toBeNull();
  });

  it('picks the scroller with the turns, not the empty one before it', () => {
    const doc = showFixture('three-turns');
    const root = adapter.getTranscriptRoot()!;
    expect(root.querySelectorAll('div.conversation-container')).toHaveLength(3);
    expect(root).toBe(doc.querySelectorAll('infinite-scroller')[1]);
  });

  it('watches class changes (the finish is one; the 2026-12 layout adds its status and answer id) and reports a generation', () => {
    showFixture('three-turns');
    expect(adapter.observedAttributes).toEqual(['class', 'data-turn-status', 'data-model-response-turn-id']);
    expect(adapter.getIndexGeneration()).toMatch(/:98a367e48f8c978e:0$/);
  });

  it('isMessageCurrent: true for the element on the page, false once it is gone', () => {
    const doc = showFixture('three-turns');
    const message = adapter.getAllMessages()[5]!;
    expect(adapter.isMessageCurrent!(message)).toBe(true);
    doc.querySelectorAll('div.conversation-container')[2]!.remove();
    expect(adapter.isMessageCurrent!(message)).toBe(false);
  });
});

describe('which chat the page shows (the jslog guard, per scroller)', () => {
  it('reads nothing when the page is another chat than the URL, and says so', () => {
    showFixture('three-turns', '/app/0000000000000001');
    expect(adapter.getAllMessages()).toEqual([]);
    expect(adapter.getIndexGeneration()).toBeNull();
    const node = (globalThis as unknown as { document: Document }).document.querySelector('model-response p')!;
    expect(adapter.explainBlockedReason!(node)).toMatch(/can't tell which chat/);
  });

  it('reads nothing while no turn is on the page (the moment of a chat switch)', () => {
    loadDom(page(''), '/app/98a367e48f8c978e');
    expect(adapter.getAllMessages()).toEqual([]);
    expect(adapter.getLastMessagePosition()).toBeNull();
  });

  // Live check B8 separated two causes; this is the second one, alone: an in-app switch away and back
  // in ONE tab must keep the numbering (same generation, so no wipe) and the ids, however the turns
  // come back.
  describe('an in-app chat switch away and back keeps the numbering (B8, one tab)', () => {
    const turns = (chat: string, from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) => turn(`ab${(from + i).toString().padStart(2, '0')}`, chat));

    it('when every turn comes back at once', () => {
      const chat = nextChat();
      const other = nextChat();
      show(chat, turns(chat, 1, 6));
      const before = { ids: ids(adapter.getAllMessages()), generation: adapter.getIndexGeneration() };
      show(other, turns(other, 1, 2));
      loadDom(page(''), `/app/${chat}`); // the moment of the switch: nothing mounted
      adapter.getAllMessages();
      show(chat, turns(chat, 1, 6));
      expect(ids(adapter.getAllMessages())).toEqual(before.ids);
      expect(adapter.getIndexGeneration()).toBe(before.generation);
    });

    it('when only the newest turns come back first and the history loads above later', () => {
      const chat = nextChat();
      const other = nextChat();
      show(chat, turns(chat, 1, 6));
      const before = { ids: ids(adapter.getAllMessages()), generation: adapter.getIndexGeneration() };
      show(other, turns(other, 1, 2));
      show(chat, turns(chat, 4, 6));
      expect(ids(adapter.getAllMessages())).toEqual(before.ids.slice(6));
      expect(adapter.getIndexGeneration()).toBe(before.generation);
      show(chat, turns(chat, 1, 6));
      expect(ids(adapter.getAllMessages())).toEqual(before.ids);
      expect(adapter.getIndexGeneration()).toBe(before.generation);
    });
  });

  it('refuses a scroller with one turn of another chat, and recovers the moment it is gone', () => {
    const chat = nextChat();
    const doc = show(chat, [turn('aa01', chat), turn('aa02', chat, { chatInJslog: 'ffffffffffffffff' })]);
    expect(adapter.getAllMessages()).toEqual([]);
    doc.getElementById('aa02')!.remove();
    expect(ids(adapter.getAllMessages())).toEqual([P(5000, 'user'), P(5000, 'assistant')]);
  });

  // v11 review, Important 3 (the ChatGPT B4 lesson: scope the guard to what it protects). A turn's
  // chat is its own answer's response-container jslog; another chat named by something INSIDE an
  // answer (a past-chat reference, say; not seen, but nothing rules it out) must not refuse the page.
  it('judges each turn by its own response-container, not by every jslog inside it', () => {
    const chat = nextChat();
    const foreign = `<span jslog="${jslog('zz99', 'ffffffffffffffff')}">a link to another chat</span>`;
    show(chat, [turn('aa01', chat), turn('aa02', chat, { answer: `see ${foreign}` })]);
    expect(ids(adapter.getAllMessages())).toEqual([P(5000, 'user'), P(5000, 'assistant'), P(5001, 'user'), P(5001, 'assistant')]);
  });

  it('reads a single scroller whose turns name no chat yet, and says once that the check is off when finished turns name none', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const chat = nextChat();
      loadDom(page(turn('aa01', chat, { finished: false }).replace(/ jslog="[^"]*"/, '')), `/app/${chat}`);
      adapter.getAllMessages();
      expect(warn).not.toHaveBeenCalled(); // a first turn still arriving: normal
      loadDom(page(turn('aa01', chat).replace(/ jslog="[^"]*"/, '')), `/app/${chat}`);
      expect(adapter.getAllMessages()).toHaveLength(2);
      adapter.getAllMessages();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]![0])).toMatch(/name no chat/);
    } finally {
      warn.mockRestore();
    }
  });

  it('does nothing on a new chat (/app)', () => {
    const chat = nextChat();
    show(chat, [turn('aa01', chat)], '/app');
    expect(adapter.getAllMessages()).toEqual([]);
    expect(adapter.getConversationId()).toBeNull();
    expect(adapter.explainBlockedReason!((globalThis as unknown as { document: Document }).document.body)).toMatch(/no chat yet/);
  });
});

describe('finished (decision 10): footer complete AND nothing pending; the window stops at the first unfinished or id-less turn', () => {
  it('the real streaming fixture: its turn is not placed, and a highlight there says it is being written', () => {
    const doc = showFixture('streaming');
    expect(adapter.getAllMessages()).toEqual([]);
    const p = doc.querySelector('model-response p')!;
    expect(adapter.getMessageForNode(p)).toBeNull();
    expect(adapter.explainBlockedReason!(p)).toMatch(/still being written/);
    expect(adapter.isStreaming(doc.querySelector('model-response') as HTMLElement)).toBe(true);
  });

  it('needs both signals: complete with something pending is not finished, nor is no-complete without pending', () => {
    const chat = nextChat();
    show(chat, [turn('aa01', chat), turn('aa02', chat, { pending: true })]);
    expect(ids(adapter.getAllMessages())).toEqual([P(5000, 'user'), P(5000, 'assistant')]);
    const chat2 = nextChat();
    show(chat2, [turn('aa01', chat2), turn('aa02', chat2, { finished: false })]);
    expect(ids(adapter.getAllMessages())).toEqual([P(5000, 'user'), P(5000, 'assistant')]);
  });

  it("the finish signal is the footer div's `complete` class (every finished turn of every fixture), not a <response-footer> element", () => {
    const doc = showFixture('image-gen');
    expect(doc.querySelectorAll('response-footer')).toHaveLength(0); // no such element: a tag check finds nothing
    const footers = [...doc.querySelectorAll('.response-footer.complete')];
    expect(footers).toHaveLength(4);
    expect(footers.every((f) => f.tagName.toLowerCase() === 'div')).toBe(true);
    expect(adapter.getAllMessages()).toHaveLength(8);
  });

  it('a finished-looking turn with NO footer is refused as still being written (a rule, not a fallback): nothing is read on a guess', () => {
    const chat = nextChat();
    const doc = show(chat, [turn('aa01', chat), turn('aa02', chat, { noFooter: true })]);
    expect(ids(adapter.getAllMessages())).toEqual([P(5000, 'user'), P(5000, 'assistant')]);
    const p = doc.querySelectorAll('model-response p')[1]!;
    expect(adapter.getMessageForNode(p)).toBeNull();
    expect(adapter.explainBlockedReason!(p)).toMatch(/still being written/);
    expect(adapter.isStreaming(doc.querySelectorAll('model-response')[1] as HTMLElement)).toBe(true);
  });

  it("the real image-gen fixture: removing one finished turn's footer cuts the window there; putting it back restores it", () => {
    const doc = showFixture('image-gen');
    const footer = doc.querySelectorAll('.response-footer.complete')[2]!;
    const parent = footer.parentElement!;
    footer.remove();
    expect(adapter.getAllMessages()).toHaveLength(4); // turns 1-2 placed; turn 3 and everything below it waits
    parent.appendChild(footer);
    expect(adapter.getAllMessages()).toHaveLength(8);
  });

  it('a still-streaming turn (pending blocks, footer not complete) is refused, and the turns above it are read', () => {
    const chat = nextChat();
    const doc = show(chat, [turn('aa01', chat), turn('aa02', chat, { pending: true, finished: false })]);
    expect(ids(adapter.getAllMessages())).toEqual([P(5000, 'user'), P(5000, 'assistant')]);
    const p = doc.querySelectorAll('model-response p')[1]!;
    expect(adapter.explainBlockedReason!(p)).toMatch(/still being written/);
    expect(adapter.getMessageForNode(doc.querySelectorAll('model-response p')[0]!)).not.toBeNull();
  });

  it('cuts at a turn with no id (a new turn, briefly); the last position is the last turn above it, since a new tail only follows it', () => {
    const chat = nextChat();
    show(chat, [turn('aa01', chat), turn('aa02', chat, { noId: true })]);
    expect(adapter.getAllMessages()).toHaveLength(2);
    expect(adapter.getLastMessagePosition()).toBe(Number(P(5000, 'assistant')));
  });

  // v11 review, Important 2.
  it('history loaded above with an unfinished turn in it: nothing restarts, nothing moves, nothing is wiped', () => {
    const chat = nextChat();
    show(chat, [turn('aa03', chat), turn('aa04', chat), turn('aa05', chat)]);
    const generation = adapter.getIndexGeneration();
    show(chat, [turn('aa01', chat), turn('aa02', chat, { pending: true }), turn('aa03', chat), turn('aa04', chat), turn('aa05', chat)]);
    expect(adapter.getIndexGeneration()).toBe(generation);
    expect(ids(adapter.getAllMessages())).toEqual([P(4998, 'user'), P(4998, 'assistant')]);
    expect(adapter.getLastMessagePosition()).toBeNull(); // known turns sit below the cut: the end is not known
    show(chat, [turn('aa01', chat), turn('aa02', chat), turn('aa03', chat), turn('aa04', chat), turn('aa05', chat)]);
    expect(adapter.getIndexGeneration()).toBe(generation);
    expect(ids(adapter.getAllMessages()).filter((_, i) => i % 2 === 0)).toEqual([4998, 4999, 5000, 5001, 5002].map((s) => P(s, 'user')));
  });

  it('a message above a cut is readable; a finished turn below an unfinished one waits', () => {
    const chat = nextChat();
    const doc = show(chat, [turn('aa01', chat), turn('aa02', chat, { finished: false }), turn('aa03', chat)]);
    const below = doc.getElementById('aa03')!.querySelector('model-response p')!;
    expect(adapter.getMessageForNode(below)).toBeNull();
    expect(adapter.explainBlockedReason!(below)).toMatch(/above this one is still being written/);
    expect(adapter.getMessageForNode(doc.getElementById('aa01')!.querySelector('model-response p')!)).not.toBeNull();
  });
});

describe('regenerate and edit (decision 9): quiet, and the numbers stay right', () => {
  it('a regenerated answer (a new turn id) takes the old turn\'s numbers; no reset, no note', () => {
    const chat = nextChat();
    show(chat, [turn('aa01', chat), turn('aa02', chat), turn('aa03', chat)]);
    const before = adapter.getIndexGeneration();
    // While regenerating: the old turn is gone and the new one has no id yet.
    show(chat, [turn('aa01', chat), turn('aa02', chat), turn('bb03', chat, { noId: true })]);
    expect(adapter.getAllMessages()).toHaveLength(4);
    show(chat, [turn('aa01', chat), turn('aa02', chat), turn('bb03', chat, { answer: 'a new answer' })]);
    const messages = adapter.getAllMessages();
    expect(ids(messages)).toEqual([P(5000, 'user'), P(5000, 'assistant'), P(5001, 'user'), P(5001, 'assistant'), P(5002, 'user'), P(5002, 'assistant')]);
    expect(adapter.getMessageContent(messages[5]!.element)).toBe('a new answer');
    expect(adapter.getIndexGeneration()).toBe(before);
    expect(adapter.getOrderStatus!(P(5002, 'assistant')).note).toBeNull();
    expect(adapter.getLastMessagePosition()).toBe(Number(P(5002, 'assistant')));
  });

  // v11 review, Important 1: while the replacement is being written, the replaced turns' rows must
  // already be cleaned up, or they are retrievable (as excerpts after the highlight) with no note.
  it('while a regenerate is being written, the last position is the last turn above it', () => {
    const chat = nextChat();
    show(chat, [turn('aa01', chat), turn('aa02', chat), turn('aa03', chat)]);
    show(chat, [turn('aa01', chat), turn('aa02', chat), turn('bb03', chat, { noId: true })]);
    expect(adapter.getLastMessagePosition()).toBe(Number(P(5001, 'assistant')));
    show(chat, [turn('aa01', chat), turn('aa02', chat), turn('bb03', chat, { finished: false })]); // id arrived, still writing
    expect(adapter.getLastMessagePosition()).toBe(Number(P(5001, 'assistant')));
  });

  it('while an edit in the middle is being written, the last position is the last turn kept above it', () => {
    const chat = nextChat();
    show(chat, [turn('aa01', chat), turn('aa02', chat), turn('aa03', chat), turn('aa04', chat)]);
    show(chat, [turn('aa01', chat), turn('bb02', chat, { pending: true })]);
    expect(adapter.getLastMessagePosition()).toBe(Number(P(5000, 'assistant')));
  });

  it('has no last position while the first message\'s edit is being written (nothing placed yet)', () => {
    const chat = nextChat();
    show(chat, [turn('aa01', chat), turn('aa02', chat)]);
    show(chat, [turn('cc01', chat, { finished: false })]);
    expect(adapter.getLastMessagePosition()).toBeNull();
  });

  it('the real fixture, regenerated: the new last turn gets the same message ids', () => {
    const doc = showFixture('three-turns');
    expect(ids(adapter.getAllMessages()).slice(4)).toEqual(['10004', '10005']);
    const last = doc.getElementById('092f2a6ae2998aab')!;
    last.id = '0123456789abcdef';
    last.querySelector('model-response p')!.textContent = 'A regenerated answer.';
    const messages = adapter.getAllMessages();
    expect(ids(messages).slice(4)).toEqual(['10004', '10005']);
    expect(adapter.getMessageContent(messages[5]!.element)).toBe('A regenerated answer.');
    expect(adapter.getIndexGeneration()).toMatch(/:0$/);
  });

  it('an edit with turns kept above: the tail is replaced; the last position moves back, so the old tail is cleaned up', () => {
    const chat = nextChat();
    show(chat, [turn('aa01', chat), turn('aa02', chat), turn('aa03', chat), turn('aa04', chat)]);
    expect(adapter.getLastMessagePosition()).toBe(Number(P(5003, 'assistant')));
    show(chat, [turn('aa01', chat), turn('aa02', chat), turn('bb03', chat)]);
    expect(ids(adapter.getAllMessages()).slice(-2)).toEqual([P(5002, 'user'), P(5002, 'assistant')]);
    expect(adapter.getLastMessagePosition()).toBe(Number(P(5002, 'assistant')));
    expect(adapter.getIndexGeneration()).toMatch(/:0$/);
  });

  it('an edit of the first message replaces the chat: numbering restarts, a new generation, still no note', () => {
    const chat = nextChat();
    show(chat, [turn('aa01', chat), turn('aa02', chat), turn('aa03', chat)]);
    show(chat, [turn('cc01', chat)]);
    expect(ids(adapter.getAllMessages())).toEqual([P(5000, 'user'), P(5000, 'assistant')]);
    expect(adapter.getIndexGeneration()).toMatch(/:1$/);
    expect(adapter.getOrderStatus!(P(5000, 'assistant'))).toMatchObject({ retrieval: 'ok', note: null });
    expect(adapter.getOrderStatus!(P(5000, 'assistant')).pageWideNote).toBeUndefined();
  });

  it('turns in a different order are a loud conflict, with a note from then on', () => {
    const chat = nextChat();
    show(chat, [turn('aa01', chat), turn('aa02', chat)]);
    show(chat, [turn('aa02', chat), turn('aa01', chat)]);
    expect(adapter.getIndexGeneration()).toMatch(/:1$/);
    expect(adapter.getOrderStatus!(P(5000, 'assistant')).note).toMatch(/changed earlier on this page/);
    // v12: the page-wide part of the note is named, so the popup's short line can put it last.
    expect(adapter.getOrderStatus!(P(5000, 'assistant')).pageWideNote).toBe(CHANGED_EARLIER_NOTE);
  });

  it('history loaded above gets lower numbers; the numbers already given do not move', () => {
    const chat = nextChat();
    show(chat, [turn('aa03', chat), turn('aa04', chat)]);
    show(chat, [turn('aa01', chat), turn('aa02', chat), turn('aa03', chat), turn('aa04', chat)]);
    expect(ids(adapter.getAllMessages())).toEqual(
      [4998, 4999, 5000, 5001].flatMap((s) => [P(s, 'user'), P(s, 'assistant')]),
    );
  });
});

describe('the stopped-answer note (decision 11): a note only, never content', () => {
  it('the real stopped fixture: read like any other answer, with the stop note', () => {
    showFixture('stopped');
    const [, answer] = adapter.getAllMessages();
    expect(adapter.getMessageContent(answer!.element).length).toBeGreaterThan(2000);
    expect(adapter.getMessageContent(answer!.element)).not.toContain('You stopped this response');
    expect(adapter.getOrderStatus!(answer!.id).note).toBe('this answer was stopped before it finished');
  });

  it('another info line gets the general note; no info line, no note; the question gets none', () => {
    const chat = nextChat();
    show(chat, [turn('aa01', chat, { info: 'Something else happened' }), turn('aa02', chat)]);
    expect(adapter.getOrderStatus!(P(5000, 'assistant')).note).toBe('there is a status line under this answer, so it may not be complete');
    expect(adapter.getOrderStatus!(P(5001, 'assistant')).note).toBeNull();
    expect(adapter.getOrderStatus!(P(5000, 'user')).note).toBeNull();
  });

  it('the content is the same with or without the info line', () => {
    const chat = nextChat();
    show(chat, [turn('aa01', chat, { info: 'You stopped this response' })]);
    const withLine = adapter.getMessageContent(adapter.getAllMessages()[1]!.element);
    const chat2 = nextChat();
    show(chat2, [turn('aa01', chat2)]);
    expect(adapter.getMessageContent(adapter.getAllMessages()[1]!.element)).toBe(withLine);
  });
});

describe('a highlight inside an excluded part gets a reason, never an explanation of it', () => {
  const docOf = () => (globalThis as unknown as { document: Document }).document;
  const blocked = (el: Element) => {
    expect(adapter.getMessageForNode(el)).toBeNull();
    return adapter.explainBlockedReason!(el);
  };

  it('a rich card', () => {
    showFixture('sources');
    expect(blocked(docOf().querySelector('card')!)).toMatch(/interactive card/);
  });

  it('an inserted image', () => {
    showFixture('prose');
    expect(blocked(docOf().querySelector('single-image')!)).toMatch(/Images and their captions/);
  });

  it('a generated image (its Edit button)', () => {
    showFixture('image-gen');
    expect(blocked(docOf().querySelector('generated-image button')!)).toMatch(/Images and their captions/);
  });

  it('code the model ran', () => {
    showFixture('math');
    expect(blocked(docOf().querySelector('code-block pre')!)).toMatch(/code the model ran/);
  });

  it('code the model ran next to ordinary code: the ran block gets the reason, the ordinary one is explainable (capture 6a)', () => {
    const doc = showFixture('ran-code');
    const [ran, ordinary] = [...doc.querySelectorAll('code-block')];
    expect(blocked(ran!.querySelector('.code-result-container')!)).toMatch(/code the model ran/);
    expect(blocked(ran!.querySelector('pre')!)).toMatch(/code the model ran/);
    const pre = ordinary!.querySelector('pre')!;
    expect(adapter.getMessageForNode(pre)).not.toBeNull();
    expect(adapter.explainBlockedReason(pre)).toBeNull();
  });

  it('a label inside the ran block ("Python", "Code output") gets the ran-code reason, not the general one (Task 15b fix 3)', () => {
    const doc = showFixture('ran-code');
    const ran = doc.querySelector('.code-result-divider')!.closest('code-block')!;
    const labels = [...ran.querySelectorAll('.code-block-decoration')];
    expect(labels.map((l) => l.textContent!.replace(/\s+/g, ' ').trim())).toEqual(['Python', 'Code output']);
    for (const label of labels) expect(blocked(label)).toMatch(/code the model ran/);
    // An ordinary block's label keeps the general reason: no enclosing part has one.
    const ordinary = [...doc.querySelectorAll('code-block')].find((cb) => !cb.querySelector('.code-result-divider'))!;
    expect(blocked(ordinary.querySelector('.code-block-decoration')!)).toMatch(/around the answer/);
  });

  it('the thinking panel (synthetic text in a real turn\'s empty panel)', () => {
    showFixture('code');
    const panel = docOf().querySelector('thinking-overlay')!;
    panel.innerHTML = '<p>Thinking about this.</p>';
    expect(blocked(panel.querySelector('p')!)).toMatch(/model's thinking/);
  });

  it('a suggested follow-up, a source title: the general reason', () => {
    showFixture('code');
    expect(blocked(docOf().querySelector('follow-up')!)).toMatch(/around the answer/);
    showFixture('attachment');
    expect(blocked(docOf().querySelector('source-inline-chip')!)).toMatch(/around the answer/);
  });

  it('the answer itself, next to those parts, is explainable', () => {
    const doc = showFixture('sources');
    const p = [...doc.querySelectorAll('message-content p')].find((el) => !el.closest('card, response-element'))!;
    expect(adapter.getMessageForNode(p)).not.toBeNull();
    expect(adapter.explainBlockedReason!(p)).toBeNull();
  });
});

describe('getParagraphAround: the paragraph as it is indexed', () => {
  const fake = (node: Node, text: string) => ({ commonAncestorContainer: node, toString: () => text }) as unknown as Range;

  it('a paragraph with a source chip in it: without the chip\'s title', () => {
    const doc = showFixture('attachment');
    const chip = doc.querySelector('source-inline-chip')!;
    const p = chip.closest('p')!;
    const text = adapter.getParagraphAround(fake(p, 'x'));
    expect(text.length).toBeGreaterThan(20);
    expect(text).not.toContain(chip.textContent!.trim());
  });

  it('a table cell gives its whole row, as indexed', () => {
    const doc = showFixture('table');
    const cell = doc.querySelectorAll('table td')[0]!;
    const row = [...cell.closest('tr')!.children].map((c) => c.textContent!.replace(/\s+/g, ' ').trim()).join(' | ');
    expect(adapter.getParagraphAround(fake(cell.firstChild ?? cell, 'x'))).toBe(row);
  });

  it('code gives the code block, with its newlines', () => {
    const doc = showFixture('code');
    const pre = doc.querySelector('code-block pre')!;
    expect(adapter.getParagraphAround(fake(pre, 'def'))).toContain('\n');
  });

  it('a question gives its paragraph, without the hidden label', () => {
    const doc = showFixture('three-turns');
    const line = doc.querySelector('p.query-text-line')!;
    expect(adapter.getParagraphAround(fake(line, 'Hi'))).toBe('Hi');
  });
});

describe('a generated image (image-gen fixture)', () => {
  it('its turn is read as the constant placeholder, so later turns can refer to it', async () => {
    const { GENERATED_IMAGE_PLACEHOLDER } = await import('./geminiAppBlocks');
    showFixture('image-gen');
    const messages = adapter.getAllMessages();
    expect(messages).toHaveLength(8);
    expect(adapter.getMessageContent(messages[3]!.element)).toBe(GENERATED_IMAGE_PLACEHOLDER);
    for (const m of messages) expect(adapter.getMessageContent(m.element).trim(), m.id).not.toBe('');
  });
});

describe('debug: unrecognised rows and unfamiliar parts (structure only)', () => {
  it('reports an unfamiliar component holding text in an answer, by tag, never its text', () => {
    const chat = nextChat();
    show(chat, [turn('aa01', chat, { answer: 'Kept.</p><flight-card><p>Secret flight text</p></flight-card><p>more' })]);
    const rows = adapter.getUnrecognizedRowIds();
    expect(rows.some((r) => r.includes('unfamiliar flight-card'))).toBe(true);
    expect(rows.join(' ')).not.toContain('Secret');
  });

  it("says WHERE the odd text sits (tags and first classes) and the turn element's tag and attribute names, never text or values", () => {
    const chat = nextChat();
    show(chat, [turn('aa01', chat, { answer: 'Kept.</p><flight-card class="fc"><p>Secret flight text</p></flight-card><p>more' })]);
    const row = adapter.getUnrecognizedRowIds().find((r) => r.includes('flight-card'))!;
    expect(row).toContain('div[class id]'); // the turn: tag and attribute NAMES
    expect(row).toContain('flight-card.fc > p'); // the path to the odd text
    expect(row).not.toContain('Secret');
    expect(row).not.toContain('aa01"'); // no attribute values
  });

  it('a filled hint slot beside a generated image is excluded, so it is no longer reported (live: the "Array(1)" in the image chat)', () => {
    const doc = showFixture('image-gen');
    doc.querySelector('elicitations')!.innerHTML = '<div><span>You can also:</span><button>Create a reusable style</button></div>';
    expect(adapter.getUnrecognizedRowIds()).toEqual([]);
  });

  it('an unfamiliar component is also said once per chat with the debug toggle off: its tag and a count, never its text (review M4a)', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      const chat = nextChat();
      show(chat, [turn('aa01', chat, { answer: 'Kept.</p><flight-card><p>Secret flight text</p></flight-card><p>more' })]);
      adapter.getAllMessages();
      adapter.getAllMessages();
      const lines = info.mock.calls.map((c) => c.map(String).join(' ')).filter((l) => l.includes('no captured layout shows'));
      expect(lines).toHaveLength(1);
      expect(lines[0]).toContain('unfamiliar flight-card (1 piece of text)');
      expect(lines[0]).not.toContain('Secret');
    } finally {
      info.mockRestore();
    }
  });

  it('none of the real fixtures is said (old layout: the aria-hidden and role tripwire is 2026-12 only)', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    try {
      for (const name of Object.keys(FIXTURE_CHAT)) {
        showFixture(name);
        adapter.getAllMessages();
      }
      expect(info.mock.calls.map((c) => String(c[0])).filter((l) => l.includes('no captured layout shows'))).toEqual([]);
    } finally {
      info.mockRestore();
    }
  });

  it('reports nothing on the real fixtures', () => {
    for (const name of Object.keys(FIXTURE_CHAT)) {
      if (name === 'streaming') continue;
      showFixture(name);
      expect(adapter.getUnrecognizedRowIds(), name).toEqual([]);
    }
  });
});

// A highlight that is all one rendered formula is sent as that formula's source (`data-math`),
// written as the reader writes it, not as the browser's selection text of its glyphs.
describe('getFormulaHighlight: a selection that is all one formula', () => {
  function textsIn(el: Element): Text[] {
    const out: Text[] = [];
    const walker = el.ownerDocument.createTreeWalker(el, 4);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n as Text).data.trim()) out.push(n as Text);
    return out;
  }
  function over(first: Text, last: Text, common: Node): Range {
    return { startContainer: first, startOffset: 0, endContainer: last, endOffset: last.data.length, commonAncestorContainer: common, toString: () => '' } as unknown as Range;
  }
  const byMath = (doc: Document, tex: string) => Array.from(doc.querySelectorAll('[data-math]')).find((m) => m.getAttribute('data-math') === tex)!;

  it('an inline formula gives $…$, and the paragraph around it contains exactly that text', () => {
    const doc = showFixture('math');
    const m = byMath(doc, '17 \\times 23');
    const t = textsIn(m.querySelector('.katex-html')!);
    const range = over(t[0]!, t[t.length - 1]!, m);
    expect(adapter.getFormulaHighlight(range)).toBe('$17 \\times 23$');
    expect(adapter.getParagraphAround(range)).toContain('$17 \\times 23$');
  });

  it('a math block gives $$…$$', () => {
    const doc = loadDom(fixture('formula'), '/app/0123456789abcdef');
    const m = byMath(doc, 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}');
    const t = textsIn(m.querySelector('.katex-html')!);
    expect(adapter.getFormulaHighlight(over(t[1]!, t[t.length - 2]!, m))).toBe('$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$');
  });

  it('a selection that also takes words around the formula: the formula once as its TeX, the words kept (v12 Task 13; was null)', () => {
    const doc = showFixture('math');
    const m = byMath(doc, '17 \\times 23');
    const p = m.closest('p')!;
    const t = textsIn(p);
    const out = adapter.getFormulaHighlight(over(t[0]!, t[t.length - 1]!, p))!;
    expect(out).not.toBeNull();
    expect(out.split('$17 \\times 23$').length - 1).toBe(1);
    expect(out).not.toContain('17×23');
    expect(adapter.getSelectionText(over(t[0]!, t[t.length - 1]!, p))).toBe(out);
    expect(adapter.getParagraphAround(over(t[0]!, t[t.length - 1]!, p))).toContain(out);
  });
});
