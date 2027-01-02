// ChatGPT keeps a turn mounted while a selection or a caret is in it, however far the user scrolls
// (docs/superpowers/plans/2027-01-02-chatgpt-held-turn.md). The page here has the real nesting, real
// ids and given positions: turn n is 600 px tall, its neighbours 12 px away, and only some are mounted.
//
// Turns are written as numbers; what the selection touches is set with select(). linkedom has no layout
// and no selection, so the two browser calls the adapter makes are stood in for: getBoundingClientRect,
// and document.getSelection with a range whose intersectsNode says which turns it touches.

import { parseHTML } from 'linkedom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SiteAdapter } from './types';

let adapter: SiteAdapter;
let chat = '';
let chatCounter = 0;
let touched: number[] = [];
/** Edited turns: turn n shown under another key. */
let keyOf: (n: number) => string;

const TURN_HEIGHT = 600;
const SPACING = 12;

function html(n: number, state: string): string {
  return `<div class="wrapper"><div data-turn-key="${keyOf(n)}" data-n="${n}"><div data-talvt-turn-state="${state}">
    <div data-user-message-bubble="true"><div class="whitespace-pre-wrap">question ${n}</div></div>
    <div data-markdown-text-style="assistant-message"><div data-dil-message-id="m-${n}"><p>answer ${n}</p></div></div>
  </div></div></div>`;
}

/** The page now holds these turns (`writing`: the one still being written). */
function show(turns: number[], o: { writing?: number; layout?: boolean } = {}): void {
  const { document } = parseHTML(
    `<!doctype html><html><body><div data-thread-find-target="conversation">${turns
      .map((n) => html(n, n === o.writing ? 'in_progress' : 'complete'))
      .join('')}</div></body></html>`,
  );
  for (const el of document.querySelectorAll<HTMLElement>('[data-turn-key]')) {
    const top = Number(el.dataset.n) * (TURN_HEIGHT + SPACING);
    const rect = o.layout === false ? { top: 0, bottom: 0, height: 0 } : { top, bottom: top + TURN_HEIGHT, height: TURN_HEIGHT };
    el.getBoundingClientRect = () => rect as DOMRect;
  }
  const g = globalThis as unknown as Record<string, unknown>;
  g.document = document;
  g.location = { pathname: `/c/${chat}` };
  (document as unknown as { getSelection: () => unknown }).getSelection = () => ({
    rangeCount: touched.length > 0 ? 1 : 0,
    getRangeAt: () => ({ intersectsNode: (node: HTMLElement) => touched.includes(Number(node.dataset?.n)) }),
  });
}

/** The selection (or caret) is now in these turns; the browser says so with an event. */
function select(...turns: number[]): void {
  touched = turns;
  const view = document.defaultView as unknown as { Event: typeof Event };
  document.dispatchEvent(new view.Event('selectionchange'));
}

const answer = (n: number) => document.querySelector<HTMLElement>(`[data-dil-message-id="m-${n}"] p`)!;
const idOf = (n: number) => adapter.getMessageForNode(answer(n))?.id ?? null;
/** Turn n's answer, when turn 1 was the first one seen. */
const A = (n: number) => String((5000 + n - 1) * 2 + 1);
const Q = (n: number) => String((5000 + n - 1) * 2);
const indexed = () => adapter.getAllMessages().map((m) => m.id);
const both = (...turns: number[]) => turns.flatMap((n) => [Q(n), A(n)]);
const noteAt = (n: number) => adapter.getOrderStatus!(idOf(n)!).note;
const recentTexts = (n: number, count: number) => adapter.getRecentMessages(idOf(n)!, count).messages.map((m) => m.text);

let warn: ReturnType<typeof vi.spyOn>;

beforeAll(async () => {
  keyOf = (n) => `k-${n}`;
  chat = 'loading';
  show([]);
  ({ chatgptAdapter: adapter } = await import('./chatgpt'));
});

beforeEach(() => {
  chat = `held-chat-${++chatCounter}`;
  const own = chat;
  keyOf = (n) => `${own}-k${n}`;
  touched = [];
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  warn.mockRestore();
});

/** Nothing was wiped, warned about or noted. */
function expectNoConflict(generation: string | null | undefined): void {
  expect(adapter.getIndexGeneration?.()).toBe(generation);
  expect(warn).not.toHaveBeenCalled();
}

describe('a turn held by the selection while the user scrolls (the false conflict)', () => {
  it.each([
    ['a selection in turn 2, scrolling down', [2], [[1, 2, 3, 4, 5, 6], [2, 5, 6, 7, 8], [2, 6, 7, 8]]],
    ['a selection across turns 2 and 3', [2, 3], [[1, 2, 3, 4, 5, 6], [2, 3, 5, 6, 7, 8], [2, 3, 6, 7, 8]]],
    ['a selection in turn 7, scrolling up', [7], [[1, 2, 3, 4, 5], [5, 6, 7, 8], [3, 4, 5, 7], [1, 7]]],
    ['a caret in turn 8, scrolling up', [8], [[1, 2, 3, 4, 5], [5, 6, 7, 8], [2, 3, 4, 8]]],
  ])('%s: no conflict, and every turn keeps its number', (_name, held, lists) => {
    show(lists[0]!);
    expect(indexed()).toEqual(both(...lists[0]!));
    const generation = adapter.getIndexGeneration?.();
    for (const list of lists.slice(1)) {
      show(list);
      select(...held);
      expect(indexed()).toEqual(both(...list));
      for (const n of list) expect(noteAt(n)).toBeNull();
    }
    expectNoConflict(generation);
  });

  it('never gives a turn below the gap the held turn as its neighbour', () => {
    show([1, 2, 3, 4, 5, 6]);
    indexed();
    show([2, 6, 7]);
    select(2);
    const recent = adapter.getRecentMessages(idOf(6)!, 3);
    expect(recent.messages.map((m) => m.text)).toEqual(['question 6']);
    expect(recent.endsAtGap).toBe(true);
    expect(recentTexts(7, 3)).toEqual(['question 6', 'answer 6', 'question 7']);
  });
});

describe('a held turn above turns never seen before (the silent case)', () => {
  beforeEach(() => {
    show([1, 2, 3]);
    indexed();
    show([2, 7, 8]); // jumped: 4, 5 and 6 were never on the page
    select(2);
  });

  it('keeps the held turn and indexes only it', () => {
    expect(indexed()).toEqual(both(2));
    expect(warn).not.toHaveBeenCalled();
  });

  it('explains the new turns from their own neighbours, and says they are not connected', () => {
    expect(noteAt(7)).toMatch(/isn't connected/);
    expect(adapter.getOrderStatus!(idOf(7)!).retrieval).toBe('disabled');
    expect(recentTexts(8, 4)).toEqual(['question 7', 'answer 7', 'question 8']);
    expect(noteAt(2)).toBeNull();
    expect(adapter.getOrderStatus!(idOf(2)!).retrieval).toBe('ok');
    expect(adapter.getUnrecognizedRowIds?.()).toEqual(['2 mounted turns not connected to the indexed part of the chat']);
  });

  it('numbers them correctly once the chat in between has been seen', () => {
    for (const list of [[2, 3, 4, 5], [2, 4, 5, 6], [2, 5, 6, 7], [2, 6, 7, 8]]) {
      show(list);
      indexed();
    }
    expect(indexed()).toEqual(both(2, 6, 7, 8));
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('requirement 2: a click in the newest answer is not a held turn far away', () => {
  it('a new answer, clicked in when it has finished: numbered, indexed, its real neighbours, no note', () => {
    show([5, 6, 7]);
    indexed();
    const generation = adapter.getIndexGeneration?.();
    show([5, 6, 7, 8]);
    select(8);
    expect(indexed()).toHaveLength(8);
    expect(Number(idOf(8))).toBe(Number(idOf(7)) + 2);
    expect(noteAt(8)).toBeNull();
    expect(adapter.getOrderStatus!(idOf(8)!).retrieval).toBe('ok');
    expect(recentTexts(8, 3)).toEqual(['question 7', 'answer 7', 'question 8']);
    expectNoConflict(generation);
  });

  it('a caret placed while the answer is still being written: the same once it has finished', () => {
    show([5, 6, 7, 8], { writing: 8 });
    select(8);
    expect(indexed()).toHaveLength(6);
    show([5, 6, 7, 8]);
    expect(Number(idOf(8))).toBe(Number(idOf(7)) + 2);
    expect(noteAt(8)).toBeNull();
    expect(recentTexts(8, 1)).toEqual(['question 8']);
    expect(recentTexts(8, 2)).toEqual(['answer 7', 'question 8']);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('requirement 4: the moment after the selection clears or moves, the old turn still mounted', () => {
  it.each([
    ['clears', []],
    ['moves to a turn on screen', [7]],
  ])('the selection %s', (_name, next) => {
    show([1, 2, 3, 4, 5, 6]);
    indexed();
    const generation = adapter.getIndexGeneration?.();
    select(2);
    show([2, 5, 6, 7, 8]);
    indexed();
    select(...next);
    expect(indexed()).toEqual(both(2, 5, 6, 7, 8));
    show([5, 6, 7, 8]); // and then it is gone
    expect(indexed()).toEqual(both(5, 6, 7, 8));
    expectNoConflict(generation);
  });

  it('a selection made and cleared without the page being read in between is remembered too', () => {
    show([1, 2, 3, 4, 5, 6]);
    indexed();
    const generation = adapter.getIndexGeneration?.();
    select(2);
    select();
    show([2, 5, 6, 7, 8]);
    expect(indexed()).toEqual(both(2, 5, 6, 7, 8));
    expectNoConflict(generation);
  });

  it('forgets a turn once it has left the page', () => {
    show([1, 2, 3, 4, 5, 6]);
    select(2);
    indexed();
    select();
    show([5, 6, 7]);
    indexed();
    show([2, 5, 6, 7]); // 2 is back beside 5 with nothing holding it: not explained by a selection
    indexed();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('requirement 5: the first list ever seen is already cut', () => {
  it('only the part on screen becomes the base; the held turn is not connected', () => {
    touched = [2];
    show([2, 6, 7]);
    expect(indexed()).toEqual(both(1, 2)); // turns 6 and 7, from the base on
    expect(idOf(6)).toBe(A(1));
    expect(noteAt(6)).toBeNull();
    expect(noteAt(2)).toMatch(/isn't connected/);
    expect(recentTexts(6, 3)).toEqual(['question 6']);
    expect(recentTexts(2, 3)).toEqual(['question 2']);
  });
});

describe('a real change of the chat is still caught, once', () => {
  it('an edit while a far-off turn is held: one conflict, and the held turn is nobody\'s neighbour after it', () => {
    show([1, 2, 3, 4, 5, 6]);
    indexed();
    show([2, 5, 6, 7]);
    select(2);
    indexed();
    const before = keyOf;
    keyOf = (n) => (n >= 7 ? `${before(n)}-edited` : before(n));
    show([2, 5, 6, 7]);
    indexed();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(noteAt(7)).toMatch(/changed earlier on this page/);
    expect(recentTexts(5, 3)).toEqual(['question 5']);
    expect(indexed()).toHaveLength(6); // 5, 6 and the edited 7; not 2
    select();
    show([5, 6, 7]);
    indexed();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('an edit made with the caret in the edited turn, nothing missing around it', () => {
    show([1, 2, 3, 4]);
    indexed();
    select(3);
    const before = keyOf;
    keyOf = (n) => (n === 3 ? `${before(n)}-edited` : before(n));
    show([1, 2, 3]);
    indexed();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('turns missing from the middle with nothing held are still a conflict', () => {
    show([1, 2, 3, 4, 5, 6]);
    indexed();
    show([2, 5, 6]);
    indexed();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('with no layout to measure (a hidden page) a held turn alone never cuts the list', () => {
    show([5, 6, 7], { layout: false });
    select(7);
    expect(indexed()).toHaveLength(6);
    expect(Number(idOf(7))).toBe(Number(idOf(6)) + 2);
  });
});
