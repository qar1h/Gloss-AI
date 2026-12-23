// The popup in a linkedom DOM. WXT's createShadowRootUi is an auto-import with no test build, so it
// is stubbed with a plain container; everything else is the real popup. linkedom has no layout and
// no KeyboardEvent: events are plain Events with `key` set, and the window size is set by hand.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import type { PopupAnchorSource, PopupHandle, PopupHandlers } from './popup';
import type { PopupAnchor } from './placement';
import { initialThreadState, threadReduce, type ThreadEvent, type ThreadState } from '../threadState';

let popup: PopupHandle;
let container: HTMLElement;
let doc: Document;
let win: Record<string, unknown>;
/** The CSS the popup handed to createShadowRootUi. */
let popupCss = '';

const RECT = { top: 10, bottom: 20, left: 10, right: 50 };
/** Where the popups of most tests open: a one-line highlight near the top left, no message rect. */
const AT: PopupAnchorSource = { anchor: { rect: RECT, lastLine: RECT, message: null } };
const QUOTE = 'a process called refraction';
const view = (theme: 'light' | 'dark' = 'light', quote = QUOTE) => ({ theme, quote });

beforeAll(async () => {
  const { window, document } = parseHTML('<!doctype html><html><body></body></html>');
  win = window as unknown as Record<string, unknown>;
  win.innerWidth = 1200;
  win.innerHeight = 800;
  doc = document as unknown as Document;
  const g = globalThis as unknown as Record<string, unknown>;
  g.window = window;
  g.document = document;
  container = document.createElement('div') as unknown as HTMLElement;
  document.body.append(container as never);
  g.createShadowRootUi = async (
    _ctx: unknown,
    options: { css?: string; onMount: (c: HTMLElement, s: { host: HTMLElement }) => void },
  ) => {
    popupCss = options.css ?? '';
    return { mount: () => options.onMount(container, { host: container }) };
  };
  const { createPopup } = await import('./popup');
  popup = await createPopup({} as never, sizeMemory);
});

/** The remembered size (local:popupSize, as index.ts keeps it): what the next open reads, what was saved and cleared. */
let remembered: { width: number; height: number } | null = null;
let savedSizes: Array<{ width: number; height: number }> = [];
let sizeClears = 0;
const sizeMemory = {
  remembered: () => remembered,
  save: (size: { width: number; height: number }) => {
    savedSizes.push(size);
    remembered = size;
  },
  clear: () => {
    sizeClears++;
    remembered = null;
  },
};

let closed = 0;
let asked: string[] = [];
const handlers = (extra: Partial<PopupHandlers> = {}): PopupHandlers => ({
  onClose: () => void closed++,
  onSimpler: () => undefined,
  onAsk: (q) => void asked.push(q),
  ...extra,
});

beforeEach(() => {
  popup.close(); // the previous test's popup, before the counters are reset
  closed = 0;
  asked = [];
  remembered = null;
  savedSizes = [];
  sizeClears = 0;
});

const thread = () => container.querySelector('.popup-thread') as HTMLElement;
const answers = () => [...container.querySelectorAll('.popup-answer')] as HTMLElement[];
const input = () => container.querySelector('.popup-input') as HTMLTextAreaElement;
const send = () => container.querySelector('.popup-send') as HTMLButtonElement;
const popupEl = () => container.querySelector('.popup') as HTMLElement;

function fire(target: EventTarget, type: string, props: Record<string, unknown> = {}): Event {
  const event = new (win.Event as typeof Event)(type, { bubbles: true, cancelable: true });
  Object.assign(event, props);
  target.dispatchEvent(event);
  return event;
}

/** A thread state after these events (the real reducer). */
function threadAfter(...events: ThreadEvent[]): ThreadState {
  return events.reduce((state, event) => threadReduce(state, event).state, initialThreadState());
}
const DONE0: ThreadEvent = { type: 'done', request: 0, text: 'x' };
const THREAD = {
  loading: () => initialThreadState(),
  idle: () => threadAfter(DONE0),
  asking: () => threadAfter(DONE0, { type: 'ask', question: 'q' }),
  regenerating: () => threadAfter(DONE0, { type: 'press' }),
  failed: () => threadAfter({ type: 'error', request: 0 }),
};

const askButton = () => container.querySelector('.popup-ask') as HTMLButtonElement;
const composerEl = () => container.querySelector('.popup-composer') as HTMLElement;
/** What the footer shows beside the context line. */
function footerMode(): 'hidden' | 'button' | 'box' | 'both' {
  if (!askButton().hidden && !composerEl().hidden) return 'both';
  if (!askButton().hidden) return 'button';
  return composerEl().hidden ? 'hidden' : 'box';
}

/**
 * An open popup whose first explanation has finished; with `box` (the default) the follow-up box was
 * opened from its Ask a follow-up button, as the user would before typing.
 */
function explained(text = 'The original explanation.', box = true): void {
  popup.open(AT, handlers(), view());
  popup.appendChunk(text);
  popup.markDone();
  popup.setComposer(THREAD.idle());
  if (box) askButton().click();
}

describe('popup — Simpler (v9 behaviour on the latest answer)', () => {
  it('a failed press restores the explanation and shows the error right above it, scrolled to it', () => {
    explained();
    thread().scrollTop = 300; // the reader had scrolled down a long explanation

    popup.beginRegenerate('Explain · simpler');
    popup.appendChunk('Half of a new');
    popup.failRegenerate();
    popup.showErrorBanner('The Gemini API is having trouble right now.', null, 'above-answer');

    const first = thread().firstElementChild as HTMLElement;
    expect(first.className).toBe('popup-banner');
    expect(first.textContent).toBe('The Gemini API is having trouble right now.');
    expect(first.nextElementSibling).toBe(answers()[0]);
    expect(thread().textContent).toContain('The original explanation.');
    expect(thread().textContent).not.toContain('Half of a new');
    expect(thread().scrollTop).toBe(0);
    expect(container.querySelector('.popup-header span')!.textContent).toBe('Explain');
  });

  it('a regenerate after a follow-up rewrites only the latest answer', () => {
    explained('EXPL');
    popup.beginFollowUp('why?');
    popup.appendChunk('because');
    popup.markDone();
    popup.beginRegenerate('Explain · simpler');
    popup.appendChunk('simpler because');
    popup.markDone();
    expect(answers().map((a) => a.textContent!.trim())).toEqual(['EXPL', 'simpler because']);
  });
});

describe('popup — follow-ups', () => {
  it('a follow-up is appended under the explanation, its question as plain text', () => {
    explained('EXPL');
    input().value = '<b>x</b>';
    popup.beginFollowUp('<b>x</b>');
    expect(input().value).toBe('');
    const question = container.querySelector('.popup-question') as HTMLElement;
    expect(question.textContent).toBe('<b>x</b>');
    expect(question.querySelector('b')).toBeNull();
    expect(answers()).toHaveLength(2);
    expect(answers()[1]!.textContent).toContain('Thinking…');
    popup.appendChunk('the answer');
    expect(answers()[0]!.textContent!.trim()).toBe('EXPL');
    expect(answers()[1]!.textContent!.trim()).toBe('the answer');
  });

  it('a failed follow-up is removed and its question comes back to the box', () => {
    explained('EXPL');
    popup.beginFollowUp('why?');
    popup.appendChunk('half');
    popup.failFollowUp('why?');
    popup.showErrorBanner('Too many requests to the Gemini API.', null, 'thread-end');
    expect(container.querySelector('.popup-question')).toBeNull();
    expect(answers()).toHaveLength(1);
    expect(thread().lastElementChild!.className).toBe('popup-banner');
    expect(thread().lastElementChild!.textContent).toBe('Too many requests to the Gemini API.');
    expect(input().value).toBe('why?');
    // The latest answer is the explanation again: a Simpler press now targets it.
    popup.beginRegenerate('Explain · simpler');
    popup.appendChunk('simpler');
    expect(answers()[0]!.textContent!.trim()).toBe('simpler');
  });

  it('the question is not put back over a new draft', () => {
    explained();
    popup.beginFollowUp('why?');
    input().value = 'a new draft';
    popup.failFollowUp('why?');
    expect(input().value).toBe('a new draft');
  });

  it('Try again on a failed follow-up (fix round 2, I1): the box is cleared when it still holds that question', () => {
    explained();
    popup.beginFollowUp('why?');
    popup.failFollowUp('why?');
    expect(input().value).toBe('why?');
    popup.showErrorBanner('The answer was cut short.', { label: 'Try again', run: () => {} }, 'thread-end');
    popup.clearBanner();
    expect(container.querySelector('.popup-banner')).toBeNull();
    popup.beginFollowUp('why?', { retry: true });
    expect(input().value).toBe('');
    expect(container.querySelector('.popup-question')!.textContent).toContain('why?');
  });

  it('Try again on a failed follow-up keeps a draft the reader typed since', () => {
    explained();
    popup.beginFollowUp('why?');
    popup.failFollowUp('why?');
    input().value = 'why? and how';
    popup.beginFollowUp('why?', { retry: true });
    expect(input().value).toBe('why? and how');
    expect(container.querySelector('.popup-question')!.textContent).toContain('why?');
  });

  it('a new follow-up clears an earlier error banner', () => {
    explained();
    popup.beginFollowUp('q1');
    popup.failFollowUp('q1');
    popup.showErrorBanner('Too many requests to the Gemini API.', null, 'thread-end');
    expect(container.querySelector('.popup-banner')).not.toBeNull();
    popup.beginFollowUp('q1');
    expect(container.querySelector('.popup-banner')).toBeNull();
  });
});

describe('popup — closing', () => {
  it('an outside click closes a fresh popup but not one the user has typed in', () => {
    explained();
    fire(doc.body, 'pointerdown');
    expect(closed).toBe(1);

    closed = 0;
    explained();
    fire(input(), 'input');
    fire(doc.body, 'pointerdown');
    expect(closed).toBe(0);
    expect(popupEl().classList.contains('visible')).toBe(true);
    fire(doc.body, 'keydown', { key: 'Escape' }); // focus on nothing in particular
    expect(closed).toBe(1);
  });

  it('a fresh popup still closes on an Escape anywhere (v1 behaviour)', () => {
    explained();
    const pageBox = doc.createElement('textarea');
    doc.body.append(pageBox);
    fire(pageBox, 'keydown', { key: 'Escape' });
    expect(closed).toBe(1);
    pageBox.remove();
  });

  it('a sticky popup ignores an Escape meant for the page (review finding)', () => {
    explained();
    fire(input(), 'input');
    const pageBox = doc.createElement('textarea'); // e.g. the chat's composer, or a message being edited
    const pageMenu = doc.createElement('button'); // e.g. a menu the site closes on Escape
    doc.body.append(pageBox, pageMenu);
    fire(pageBox, 'keydown', { key: 'Escape' });
    fire(pageMenu, 'keydown', { key: 'Escape' });
    expect(closed).toBe(0);

    // A page handler that already used the Escape (preventDefault) is not ours either.
    const swallow = (event: Event) => event.preventDefault();
    doc.body.addEventListener('keydown', swallow);
    fire(doc.body, 'keydown', { key: 'Escape' });
    doc.body.removeEventListener('keydown', swallow);
    expect(closed).toBe(0);

    // From inside the popup it still closes.
    fire(container.querySelector('.popup-simpler')!, 'keydown', { key: 'Escape' });
    expect(closed).toBe(1);
    pageBox.remove();
    pageMenu.remove();
  });

  it('a follow-up also makes it stick, and × still closes', () => {
    explained();
    popup.beginFollowUp('why?');
    fire(doc.body, 'pointerdown');
    expect(closed).toBe(0);
    (container.querySelector('.popup-close') as HTMLButtonElement).click();
    expect(closed).toBe(1);
  });

  it('a new open is not sticky', () => {
    explained();
    fire(input(), 'input');
    explained();
    fire(doc.body, 'pointerdown');
    expect(closed).toBe(2); // the re-open closed the first, the click the second
  });
});

describe('popup — the text box', () => {
  it('keys and paste in the box do not reach the page', () => {
    explained();
    const seen: string[] = [];
    const types = ['keydown', 'keyup', 'keypress', 'beforeinput', 'input', 'paste', 'copy', 'cut'];
    // Dropping text into the box (review finding: ChatGPT has a page-wide drop zone).
    types.push('dragenter', 'dragover', 'dragleave', 'drop');
    for (const type of types) {
      doc.addEventListener(type, () => seen.push(type));
      fire(input(), type, { key: 'a' });
    }
    expect(seen).toEqual([]);
  });

  it('Enter sends; Shift+Enter, composing and a disabled Send do not', () => {
    explained();
    input().value = 'why?';
    fire(input(), 'keydown', { key: 'Enter', shiftKey: true });
    fire(input(), 'keydown', { key: 'Enter', isComposing: true });
    expect(asked).toEqual([]);
    const enter = fire(input(), 'keydown', { key: 'Enter' });
    expect(asked).toEqual(['why?']);
    expect(enter.defaultPrevented).toBe(true);

    popup.setComposer(THREAD.regenerating()); // sending waits while an answer is on its way
    fire(input(), 'keydown', { key: 'Enter' });
    send().click();
    expect(asked).toEqual(['why?']);
    expect(send().disabled).toBe(true);
    expect(input().value).toBe('why?'); // the text stays until it is really sent
  });

  it('the Send button sends', () => {
    explained();
    input().value = 'how?';
    send().click();
    expect(asked).toEqual(['how?']);
  });

  it('has no text box without onAsk', () => {
    popup.open(AT, { onClose: () => undefined }, view());
    popup.setComposer(THREAD.idle());
    expect(footerMode()).toBe('hidden'); // nor an Ask a follow-up button
  });
});

// ---- v12 Task 8: placement (plan section 1) ------------------------------------------------------

/** A one-line highlight at these rows (its last line is itself), optionally with its message's rect. */
function at(top: number, bottom: number, left = 50, message: PopupAnchor['message'] = null): PopupAnchor {
  const r = { top, bottom, left, right: left + 40 };
  return { rect: r, lastLine: r, message };
}

describe('popup — placement (Task 8)', () => {
  let frames: Array<(time: number) => void>;
  let viewportListeners: Map<string, Set<() => void>>;
  let undo: Array<() => void>;

  /** The popup's transform scale (its open animation starts at 0.97): it shrinks bounding rects, not layout. */
  let transformScale = 1;

  /**
   * linkedom has no layout: `el` reports `height()` as its layout height (offsetHeight) until the test
   * ends, and its bounding rect as that height under the popup's current transform scale.
   */
  function measured(el: Element, height: () => number): void {
    Object.defineProperty(el, 'offsetHeight', { configurable: true, get: () => height() });
    Object.defineProperty(el, 'getBoundingClientRect', {
      configurable: true,
      value: () => {
        const h = height() * transformScale;
        return { top: 0, left: 0, right: 0, bottom: h, width: 0, height: h };
      },
    });
    undo.push(() => {
      delete (el as unknown as Record<string, unknown>).offsetHeight;
      delete (el as unknown as Record<string, unknown>).getBoundingClientRect;
    });
  }

  /** The window's client size (no scrollbar), until the test ends. */
  function clientSize(width: number, height: number): void {
    const root = doc.documentElement as unknown as Record<string, unknown>;
    Object.defineProperty(root, 'clientWidth', { configurable: true, get: () => width });
    Object.defineProperty(root, 'clientHeight', { configurable: true, get: () => height });
    undo.push(() => {
      delete root.clientWidth;
      delete root.clientHeight;
    });
  }

  const header = () => container.querySelector('.popup-header') as HTMLElement;
  const footer = () => container.querySelector('.popup-footer') as HTMLElement;
  const runFrames = (): void => {
    for (const frame of frames.splice(0)) frame(0);
  };
  const fireViewport = (type: string): void => {
    for (const listener of viewportListeners.get(type) ?? []) listener();
  };

  beforeEach(() => {
    frames = [];
    transformScale = 1;
    viewportListeners = new Map();
    undo = [];
    win.requestAnimationFrame = (callback: (time: number) => void) => frames.push(callback);
    win.cancelAnimationFrame = (id: number) => {
      frames[id - 1] = () => undefined;
    };
    win.visualViewport = {
      addEventListener: (type: string, listener: () => void) => {
        if (!viewportListeners.has(type)) viewportListeners.set(type, new Set());
        viewportListeners.get(type)!.add(listener);
      },
      removeEventListener: (type: string, listener: () => void) => void viewportListeners.get(type)?.delete(listener),
    };
  });

  afterEach(() => {
    popup.close();
    for (const step of undo.splice(0).reverse()) step();
    delete win.requestAnimationFrame;
    delete win.cancelAnimationFrame;
    delete win.visualViewport;
  });

  it('opening near the bottom of the screen places it above the highlight', () => {
    popup.open({ anchor: at(740, 760) }, handlers(), view());
    expect(popupEl().style.bottom).toBe('66px');
    expect(popupEl().style.top).toBe('');
    expect(popupEl().style.maxHeight).toBe('480px'); // 60 % of 800
    expect(popupEl().style.width).toBe('420px');
    expect(popupEl().getAttribute('data-placement')).toBe('above');
  });

  it('opening with room below places it below', () => {
    popup.open(AT, handlers(), view());
    expect(popupEl().style.top).toBe('26px');
    expect(popupEl().style.bottom).toBe('');
    expect(popupEl().getAttribute('data-placement')).toBe('below');
  });

  it('beside the answer when the margin next to its message fits', () => {
    popup.open({ anchor: at(200, 220, 400, { top: 0, bottom: 2000, left: 300, right: 700 }) }, handlers(), view());
    expect(popupEl().getAttribute('data-placement')).toBe('side');
    expect(popupEl().style.left).toBe('708px');
    expect(popupEl().style.top).toBe('200px');
  });

  it('client width, not inner width: nothing under a page scrollbar', () => {
    clientSize(1185, 800); // innerWidth is 1200: a 15 px scrollbar
    popup.open({ anchor: at(100, 120, 1150) }, handlers(), view());
    expect(popupEl().style.left).toBe(`${1185 - 8 - 420}px`);
  });

  it('the minimum height is the measured header, quote line and footer (box hidden) + MIN_THREAD_HEIGHT', () => {
    // Top chrome 44 + 2 (borders) + 36 + 16 (the quote, shown from the first words) = 98; the footer
    // with the box hidden is 51, with it 97. Minimum: 98 + 51 + 80 = 229. Below has exactly 240.
    measured(header(), () => 44);
    measured(quoteEl(), () => 36);
    measured(footer(), () => (composerEl().hidden ? 51 : 97));
    popup.open({ anchor: at(526, 546) }, handlers(), view());
    expect(popupEl().getAttribute('data-placement')).toBe('below');
    expect(popupEl().style.maxHeight).toBe('240px');
    expect(quoteEl().hidden).toBe(true); // measured, not shown, while loading
    // The first words show the quote line: its room was kept, so nothing moves.
    popup.appendChunk('Refraction');
    expect(quoteEl().hidden).toBe(false);
    expect(popupEl().getAttribute('data-placement')).toBe('below');
  });

  it('fix round 1, M1: the open animation\'s scale (0.97) does not change the measured chrome', () => {
    // At the minimum exactly: 44 + 2 + 36 + 16 + 51 + 80 = 229, and below has 229. Read through the
    // scaled bounding rects the chrome would be about 3 % short, and the popup would go below where the
    // full chrome does not fit, so the first words or the box would then move it.
    measured(header(), () => 44);
    measured(quoteEl(), () => 36);
    measured(footer(), () => (composerEl().hidden ? 51 : 97));
    popup.open({ anchor: at(537, 557) }, handlers(), view());
    const unscaled = popupEl().getAttribute('style');
    expect(popupEl().getAttribute('data-placement')).toBe('below');
    expect(popupEl().style.maxHeight).toBe('229px');

    transformScale = 0.97;
    popup.open({ anchor: at(537, 557) }, handlers(), view());
    expect(popupEl().getAttribute('style')).toBe(unscaled);
    // One pixel less room below: the full chrome no longer fits there, scaled or not.
    popup.open({ anchor: at(538, 558) }, handlers(), view());
    expect(popupEl().getAttribute('data-placement')).toBe('above');
  });

  it('the first words never move it: the quote line\'s room is kept from open', () => {
    // Below has 200: enough without the quote (44 + 2 + 51 + 80 = 177), not with it (229).
    measured(header(), () => 44);
    measured(quoteEl(), () => 36);
    measured(footer(), () => (composerEl().hidden ? 51 : 97));
    popup.open({ anchor: at(566, 586) }, handlers(), view());
    expect(popupEl().getAttribute('data-placement')).toBe('above');
    const before = popupEl().getAttribute('style');
    popup.appendChunk('Refraction');
    expect(popupEl().getAttribute('style')).toBe(before);
    // No quote text, no quote line: nothing is kept for it.
    popup.open({ anchor: at(566, 586) }, handlers(), view('light', ''));
    expect(popupEl().getAttribute('data-placement')).toBe('below');
  });

  it('the footer is never clipped: opening the box at the minimum height places the popup again', () => {
    measured(header(), () => 44);
    measured(quoteEl(), () => 36);
    measured(footer(), () => (composerEl().hidden ? 51 : 97));
    popup.open({ anchor: at(526, 546) }, handlers(), view());
    popup.appendChunk('Refraction');
    popup.markDone();
    popup.setComposer(THREAD.idle());
    expect(popupEl().getAttribute('data-placement')).toBe('below'); // the pill keeps the footer's height
    askButton().click(); // 98 + 97 + 80 = 275 > 240: below no longer fits
    expect(popupEl().getAttribute('data-placement')).toBe('above');
    expect(popupEl().style.maxHeight).toBe('480px');
  });

  it('a box that fits changes nothing', () => {
    measured(header(), () => 44);
    measured(footer(), () => (composerEl().hidden ? 51 : 97));
    explained();
    expect(popupEl().getAttribute('data-placement')).toBe('below');
    expect(popupEl().style.top).toBe('26px');
  });

  it('M3: with the full context open, the thread keeps MIN_THREAD_HEIGHT (the text is capped against the popup)', () => {
    // Below has 260: 98 top + 51 footer + 8 gap + 80 thread leaves 23 px for the opened text.
    measured(header(), () => 44);
    measured(quoteEl(), () => 36);
    measured(contextFull(), () => 75);
    measured(footer(), () => 51 + (contextFull().hidden ? 0 : 8 + 75));
    popup.open({ anchor: at(506, 526) }, handlers(), view());
    popup.appendChunk('Refraction');
    popup.markDone();
    popup.setFooter({ short: 'a', full: 'a · b · c' });
    expect(popupEl().style.maxHeight).toBe('260px');
    infoButton().click();
    expect(contextFull().hidden).toBe(false);
    expect(popupEl().getAttribute('data-placement')).toBe('below');
    expect(contextFull().style.maxHeight).toBe('min(calc(4 * 1.45em), 23px)');
    infoButton().click();
    expect(contextFull().style.maxHeight).toBe('');
  });

  it('M3: with no room for one line of the opened text, the popup is placed again', () => {
    // Below has 240: 98 + 51 + 8 + 19 (one line) + 80 = 256 does not fit.
    measured(header(), () => 44);
    measured(quoteEl(), () => 36);
    measured(contextFull(), () => 75);
    measured(footer(), () => 51 + (contextFull().hidden ? 0 : 8 + 75));
    popup.open({ anchor: at(526, 546) }, handlers(), view());
    popup.setFooter({ short: 'a', full: 'a · b · c' });
    infoButton().click();
    expect(popupEl().getAttribute('data-placement')).toBe('above');
    // 480 - 98 - 51 - 8 - 80
    expect(contextFull().style.maxHeight).toBe('min(calc(4 * 1.45em), 243px)');
  });

  it('the CSS sizes the popup measures by: the quote line\'s 16 px gap, the footer\'s 8 px gap, one 13 px line of full text', () => {
    expect(rule('.popup-quote')).toMatch(/margin:\s*16px 16px 0/);
    expect(rule('.popup-footer')).toMatch(/gap:\s*8px/);
    expect(rule('.popup-context-full')).toMatch(/font-size:\s*13px/);
    expect(rule('.popup-context-full')).toMatch(/line-height:\s*1\.45/);
    expect(rule('.popup-context-full')).toMatch(/max-height:\s*calc\(4 \* 1\.45em\)/);
    expect(rule('.popup')).toMatch(/border:\s*1px solid/);
  });

  it('placed again on a window resize, at most once per frame, from the anchor read again', () => {
    let reads = 0;
    let fresh: PopupAnchor | null = at(300, 320);
    popup.open({ anchor: at(100, 120), reread: () => (reads++, fresh) }, handlers(), view());
    expect(popupEl().style.top).toBe('126px');
    fire(win as unknown as EventTarget, 'resize');
    fire(win as unknown as EventTarget, 'resize');
    expect(frames).toHaveLength(1);
    expect(reads).toBe(0);
    runFrames();
    expect(reads).toBe(1);
    expect(popupEl().style.top).toBe('326px');

    // Task 10: a highlight that can't be read again (gone, collapsed, not re-anchored) counts as off
    // screen (plan section 4): a fresh popup closes, never placed by a stale anchor.
    fresh = null;
    clientSize(1200, 300);
    fire(win as unknown as EventTarget, 'resize');
    runFrames();
    expect(popup.isOpen()).toBe(false);
  });

  it('V12-P9: a zoom change (visualViewport resize) places it again beside or below its highlight', () => {
    const message = { top: 0, bottom: 2000, left: 300, right: 700 };
    let anchor = at(200, 220, 400, message);
    popup.open({ anchor, reread: () => anchor }, handlers(), view());
    expect(popupEl().getAttribute('data-placement')).toBe('side');
    // At 200 % the page is half as wide in CSS px and the highlight is elsewhere: no room beside it.
    clientSize(600, 400);
    anchor = at(150, 170, 200, { top: 0, bottom: 1000, left: 100, right: 500 });
    fireViewport('resize');
    runFrames();
    expect(popupEl().getAttribute('data-placement')).toBe('below');
    expect(popupEl().style.top).toBe('176px');
    expect(popupEl().style.width).toBe('420px'); // 70 % of 600
  });

  it('nothing is placed after close, and a pending frame is dropped', () => {
    let reads = 0;
    popup.open({ anchor: at(100, 120), reread: () => (reads++, null) }, handlers(), view());
    fire(win as unknown as EventTarget, 'resize');
    popup.close();
    runFrames();
    expect(reads).toBe(0);
    fire(win as unknown as EventTarget, 'resize');
    fireViewport('resize');
    expect(frames).toHaveLength(0);
  });
});

/** Every declaration of every rule whose selector list names `selector` exactly. */
function rule(selector: string): string {
  return [...popupCss.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter((m) => m[1]!.split(',').map((part) => part.trim()).includes(selector))
    .map((m) => m[2]!)
    .join(';');
}

describe('popup — theme (v12, plan section 9)', () => {
  it('outlined pills and the unfocused box use controlBorder; dividers and the popup edge use border', () => {
    expect(rule('.popup-simpler')).toMatch(/border:\s*1px solid var\(--gl-control-border\)/);
    expect(rule('.popup-input')).toMatch(/border:\s*1px solid var\(--gl-control-border\)/);
    expect(rule('.popup')).toMatch(/border:\s*1px solid var\(--gl-border\)/);
    expect(rule('.popup-header')).toMatch(/border-bottom:\s*1px solid var\(--gl-border\)/);
    expect(rule('.popup-footer')).toMatch(/border-top:\s*1px solid var\(--gl-border\)/);
  });

  it('its shadow root gets both modes of the theme', async () => {
    const { themeCss } = await import('./theme');
    expect(popupCss).toContain(themeCss());
  });

  it('open sets the theme it is given on the popup', () => {
    popup.open(AT, handlers(), view('dark'));
    expect(popupEl().getAttribute('data-theme')).toBe('dark');
    popup.open(AT, handlers(), view('light'));
    expect(popupEl().getAttribute('data-theme')).toBe('light');
  });
});

// ---- v12, plan section 12: the popup's structure and the look of each state (pictures 02–07) -----

const quoteEl = () => container.querySelector('.popup-quote') as HTMLElement;
const badgeEl = () => container.querySelector('.popup-badge') as HTMLElement;
const contextText = () => container.querySelector('.popup-context-text') as HTMLElement;
const infoButton = () => container.querySelector('.popup-info') as HTMLButtonElement;
const contextFull = () => container.querySelector('.popup-context-full') as HTMLElement;
const caret = () => container.querySelector('.popup-caret');
const moreEl = () => container.querySelector('.popup-context-more') as HTMLElement;

describe('popup — each state (v12)', () => {
  it('loading shows 3 placeholder lines and "Reading the chat…"', () => {
    popup.open(AT, handlers(), view());
    const skeleton = answers()[0]!.querySelectorAll('.popup-skeleton-line');
    expect(skeleton).toHaveLength(3);
    expect(contextText().textContent).toBe('Reading the chat…');
    expect(infoButton().disabled).toBe(true); // the line's icon, with nothing more to show yet
    // The first chunk replaces the placeholder.
    popup.appendChunk('Refraction');
    expect(answers()[0]!.querySelector('.popup-skeleton-line')).toBeNull();
    // The lines are drawn: a height, a Soft fill, rounded.
    expect(rule('.popup-skeleton-line')).toMatch(/height:\s*\d+px/);
    expect(rule('.popup-skeleton-line')).toMatch(/var\(--gl-soft\)/);
  });

  it('streaming shows the caret; done removes it', () => {
    popup.open(AT, handlers(), view());
    expect(caret()).toBeNull(); // not while loading
    popup.appendChunk('**Refraction** is the bending');
    popup.appendChunk(' of light.\n\nIt slows in water');
    // The caret ends the text: inside the last paragraph, after its words, and adds no text.
    const last = answers()[0]!.querySelector('p:last-of-type') as HTMLElement;
    expect(last.lastElementChild?.className).toBe('popup-caret');
    expect(answers()[0]!.textContent).toContain('Refraction is the bending of light.');
    expect(answers()[0]!.textContent!.trim().endsWith('It slows in water')).toBe(true);
    expect(container.querySelectorAll('.popup-caret')).toHaveLength(1);
    popup.markDone();
    expect(caret()).toBeNull();

    // A follow-up's answer streams with the caret too, and only the latest answer has it.
    popup.setComposer(THREAD.idle());
    popup.beginFollowUp('why?');
    popup.appendChunk('Because');
    expect(answers()[1]!.querySelector('.popup-caret')).not.toBeNull();
    expect(answers()[0]!.querySelector('.popup-caret')).toBeNull();
    popup.markDone();
    expect(caret()).toBeNull();

    // While Simplify waits for its first chunk the old text is greyed with no caret; then it streams.
    popup.beginRegenerate('simpler');
    expect(caret()).toBeNull();
    popup.appendChunk('Simpler');
    expect(caret()).not.toBeNull();
    popup.failRegenerate();
    expect(caret()).toBeNull();

    expect(rule('.popup-caret')).toMatch(/width:\s*2px/);
    expect(rule('.popup-caret')).toMatch(/animation:/);
  });

  it('the quote is the selection text, cut by CSS, set as text', () => {
    const selected = '<b>a</b> process called\nrefraction';
    popup.open(AT, handlers(), view('light', selected));
    popup.appendChunk('Refraction');
    expect(quoteEl().hidden).toBe(false);
    expect(quoteEl().textContent).toBe(selected);
    expect(quoteEl().querySelector('b')).toBeNull();
    // One line, cut with … by CSS (never by our code), on Surface 2, between header and thread.
    expect(rule('.popup-quote')).toMatch(/white-space:\s*nowrap/);
    expect(rule('.popup-quote')).toMatch(/overflow:\s*hidden/);
    expect(rule('.popup-quote')).toMatch(/text-overflow:\s*ellipsis/);
    expect(rule('.popup-quote')).toMatch(/background:\s*var\(--gl-surface-2\)/);
    expect(quoteEl().previousElementSibling?.className).toBe('popup-header');
    expect(quoteEl().nextElementSibling).toBe(thread().parentElement); // the thread's box (Task 5: it draws the fades)
    // Still there once finished, and through a thread.
    popup.markDone();
    popup.beginFollowUp('why?');
    expect(quoteEl().hidden).toBe(false);
    // A new open shows the new selection.
    popup.open(AT, handlers(), view('light', 'another'));
    popup.appendChunk('x');
    expect(quoteEl().textContent).toBe('another');
  });

  it('the quote is absent while loading, on errors and on first run', () => {
    popup.open(AT, handlers(), view());
    expect(quoteEl().hidden).toBe(true); // loading
    popup.showErrorBanner('Could not prepare the explanation: index unreadable', null, 'top');
    expect(quoteEl().hidden).toBe(true);

    // A first explanation that failed after it began streaming: the error replaces it, so does the quote.
    popup.open(AT, handlers(), view());
    popup.appendChunk('Half');
    popup.showErrorBanner('the connection closed', null, 'top');
    expect(quoteEl().hidden).toBe(true);

    // An unreadable selection (index.ts) shows its reason as a banner too.
    popup.open(AT, { onClose: () => undefined }, view());
    popup.showErrorBanner('This message is still being written.', null, 'top');
    expect(quoteEl().hidden).toBe(true);

    // The first-run card (no key yet).
    popup.open(AT, handlers(), view());
    popup.showFirstRun(() => undefined, 'https://aistudio.google.com/apikey');
    expect(quoteEl().hidden).toBe(true);
    // And the footer no longer says it is reading the chat.
    expect(contextText().textContent).not.toBe('Reading the chat…');
  });

  it('the badge shows the level name; none at level 0', async () => {
    const { SIMPLICITY_LEVELS } = await import('@/context/levels');
    expect(SIMPLICITY_LEVELS.map((l) => l.badge)).toEqual(['', 'simpler', 'even simpler', 'simplest']);
    // The level labels (console report, debug labels) are unchanged.
    expect(SIMPLICITY_LEVELS.map((l) => l.label)).toEqual(['Explain', 'Explain · simpler', 'Explain · even simpler', 'Explain · simplest']);

    explained();
    expect(badgeEl().hidden).toBe(true);
    const title = container.querySelector('.popup-title') as HTMLElement;
    expect(title.textContent).toBe('Explain');
    expect(title.nextElementSibling).toBe(badgeEl()); // beside "Explain"

    popup.setLevelBadge('simpler');
    expect(badgeEl().hidden).toBe(false);
    expect(badgeEl().textContent).toBe('simpler');
    popup.setLevelBadge('');
    expect(badgeEl().hidden).toBe(true);

    // Simplify: the badge changes with the first chunk of the new text, and comes back if it fails.
    popup.beginRegenerate('simpler');
    expect(badgeEl().hidden).toBe(true);
    popup.appendChunk('Simpler text');
    expect(badgeEl().textContent).toBe('simpler');
    popup.markDone();
    popup.beginRegenerate('even simpler');
    popup.appendChunk('Even simpler');
    popup.failRegenerate();
    expect(badgeEl().textContent).toBe('simpler');
    expect(title.textContent).toBe('Explain');

    // A new popup starts at level 0.
    explained();
    expect(badgeEl().hidden).toBe(true);
    expect(rule('.popup-badge')).toMatch(/background:\s*var\(--gl-soft\)/);
  });

  it('questions are Soft bubbles on the right', () => {
    explained('EXPL');
    popup.beginFollowUp('Why does light slow down in water?');
    const question = container.querySelector('.popup-question') as HTMLElement;
    expect(question.previousElementSibling).toBe(answers()[0]);
    expect(rule('.popup-question')).toMatch(/background:\s*var\(--gl-soft\)/);
    expect(rule('.popup-question')).toMatch(/align-self:\s*flex-end/);
    expect(rule('.popup-question')).toMatch(/border-radius:/);
    // Answers plain on the left, 12 px between thread items.
    expect(rule('.popup-thread')).toMatch(/flex-direction:\s*column/);
    expect(rule('.popup-thread')).toMatch(/gap:\s*12px/);
    expect(rule('.popup-answer')).not.toMatch(/background/);
  });

  it('a note replaces the short line; ⓘ shows the full text', () => {
    explained();
    const full =
      'The chat index is still catching up (20 messages on the page are not searchable yet) · 8 excerpts from elsewhere in the chat · 62 messages indexed';
    popup.setFooter({ short: 'The chat index is still catching up (20 messages on the page are not searchable yet)', full });
    expect(contextText().textContent).toBe('The chat index is still catching up (20 messages on the page are not searchable yet)');
    expect(infoButton().disabled).toBe(false);
    expect(contextFull().hidden).toBe(true);
    expect(infoButton().getAttribute('aria-expanded')).toBe('false');

    infoButton().click();
    expect(contextFull().hidden).toBe(false);
    expect(contextFull().textContent).toBe(full);
    expect(infoButton().getAttribute('aria-expanded')).toBe('true');
    infoButton().click();
    expect(contextFull().hidden).toBe(true);

    // P13 (Task G3): in a popup narrower than the default 420 px (386 px inside the footer's padding and
    // the borders) the line has a row of its own, in full, and the pill is on the row below. By the
    // popup's width (a container query), never the window's.
    expect(rule('.popup-footer')).toMatch(/container-type:\s*inline-size/);
    const narrow = popupCss.slice(popupCss.indexOf('@container (max-width: 385px)'));
    const narrowRule = (selector: string) => narrow.match(new RegExp(`${selector.replace(/[.-]/g, '\\$&')} \\{([^}]*)\\}`))![1]!;
    expect(narrowRule('.popup-footer-row')).toMatch(/flex-wrap:\s*wrap/);
    expect(narrowRule('.popup-context')).toMatch(/flex-basis:\s*100%/);
    expect(narrowRule('.popup-context-text')).toMatch(/-webkit-line-clamp:\s*none/);
    expect(popupCss).not.toMatch(/@media \([^)]*width/);

    // Grey text, not a banner; up to two lines at the default width, cut with ….
    expect(rule('.popup-context-text')).toMatch(/color:\s*var\(--gl-muted\)/);
    expect(rule('.popup-context-text')).toMatch(/text-overflow:\s*ellipsis/);
    expect(rule('.popup-context-text')).toMatch(/-webkit-line-clamp:\s*2/);
    expect(rule('.popup-context-text')).not.toMatch(/white-space:\s*nowrap/);
    expect(rule('.popup-context-text')).not.toMatch(/background/);

    // Set as text, never HTML; with nothing more to show ⓘ does nothing; empty hides the line.
    popup.setFooter({ short: '<b>x</b>', full: '<b>x</b>' });
    expect(contextText().querySelector('b')).toBeNull();
    expect(infoButton().disabled).toBe(true);
    popup.setFooter({ short: '', full: '' });
    expect((container.querySelector('.popup-context') as HTMLElement).hidden).toBe(true);

    // A new popup starts collapsed and reading the chat.
    popup.setFooter({ short: 'a', full: 'a · b' });
    infoButton().click();
    explained();
    expect(contextFull().hidden).toBe(true);
    expect(contextText().textContent).toBe('Reading the chat…');
  });

  it('"+N more" shows how many further warnings are behind ⓘ, as text; nothing when there are none', () => {
    explained();
    expect(moreEl().hidden).toBe(true); // loading: none
    popup.setFooter({ short: 'This answer was stopped before it finished', full: 'a · b · c', more: 1 });
    expect(moreEl().hidden).toBe(false);
    expect(moreEl().textContent).toBe('+1 more');
    // Right beside ⓘ, inside its button, before the warning: [ⓘ][+1 more][warning…] (fix round 2).
    expect(moreEl().parentElement).toBe(infoButton());
    expect(moreEl().previousElementSibling?.tagName.toLowerCase()).toBe('svg');
    expect(infoButton().nextElementSibling).toBe(contextText());
    expect(infoButton().getAttribute('aria-label')).toBe('Show full context (1 more warning)');
    expect(infoButton().title).toBe('Show full context (1 more warning)');
    popup.setFooter({ short: 'x', full: 'x · y · z', more: 2 });
    expect(moreEl().textContent).toBe('+2 more');
    expect(infoButton().getAttribute('aria-label')).toBe('Show full context (2 more warnings)');
    popup.setFooter({ short: '8 excerpts · 62 messages indexed', full: 'longer', more: 0 });
    expect(moreEl().hidden).toBe(true);
    expect(infoButton().getAttribute('aria-label')).toBe('Show full context');
    popup.setFooter({ short: 'a', full: 'a · b' }); // `more` left out: none
    expect(moreEl().hidden).toBe(true);
    // A new popup starts with none.
    popup.setFooter({ short: 'x', full: 'x · y', more: 1 });
    explained();
    expect(moreEl().hidden).toBe(true);
    expect(rule('.popup-context-more')).toMatch(/color:\s*var\(--gl-muted\)/);
  });

  it('clicking "+N more" opens the full text, as ⓘ does, and closes it again', () => {
    explained();
    popup.setFooter({ short: 'This answer was stopped before it finished', full: 'This answer was stopped · a · b', more: 1 });
    expect(contextFull().hidden).toBe(true);
    fire(moreEl(), 'click');
    expect(contextFull().hidden).toBe(false);
    expect(contextFull().textContent).toBe('This answer was stopped · a · b');
    expect(infoButton().getAttribute('aria-expanded')).toBe('true');
    fire(moreEl(), 'click');
    expect(contextFull().hidden).toBe(true);
    expect(infoButton().getAttribute('aria-expanded')).toBe('false');
  });

  it('the full text behind ⓘ has a height limit and scrolls, so it never takes the thread\'s room (review M3)', () => {
    expect(rule('.popup-context-full')).toMatch(/max-height:\s*calc\(4 \* 1\.45em\)/);
    expect(rule('.popup-context-full')).toMatch(/overflow-y:\s*auto/);
  });

  it('the caret never goes inside a formula or a drawing (review M6)', () => {
    for (const [markdown, inside] of [
      ['Area is <math><mi>x</mi></math>', 'math'],
      ['A shape <svg><circle r="1"></circle></svg>', 'svg'],
      ['The formula <span class="katex"><span class="katex-html">x</span></span>', '.katex'],
    ] as const) {
      popup.open(AT, handlers(), view());
      popup.appendChunk(markdown);
      expect(answers()[0]!.querySelector(inside), `${markdown} survives sanitising`).not.toBeNull();
      const c = caret();
      expect(c, markdown).not.toBeNull();
      expect(c!.closest(inside), markdown).toBeNull();
      expect(c!.parentElement!.tagName.toLowerCase(), markdown).toBe('p');
    }
  });

  it('Simplify is an outlined pill in controlBorder; × is an icon with a tooltip', () => {
    explained();
    expect(rule('.popup-simpler')).toMatch(/border:\s*1px solid var\(--gl-control-border\)/);
    expect(rule('.popup-simpler')).toMatch(/border-radius:\s*999px/);
    expect(rule('.popup-simpler')).toMatch(/background:\s*transparent/);
    expect(rule('.popup-button')).toMatch(/height:\s*28px/);
    expect(container.querySelector('.popup-simpler')!.classList.contains('popup-button')).toBe(true);

    const close = container.querySelector('.popup-close') as HTMLButtonElement;
    expect(close.getAttribute('aria-label')).toBe('Close');
    expect(close.title).toBe('Close');
    expect(close.querySelector('svg')).not.toBeNull();
    expect(close.textContent).toBe('');
    expect(rule('.popup-close')).toMatch(/width:\s*28px/);
    expect(rule('.popup-close')).toMatch(/height:\s*28px/);

    // Send is a filled pill in Strong, faded while the box is empty.
    expect(rule('.popup-send')).toMatch(/background:\s*var\(--gl-strong\)/);
    expect(rule('.popup-send')).toMatch(/color:\s*var\(--gl-strong-text\)/);
    // (Task 6: faded by being disabled while the box is empty, see "the arrow is faded while empty".)
    expect(popupCss).toMatch(/\.popup-send:disabled\s*\{[^}]*opacity/);
    // The hover look is a slight background tint.
    expect(popupCss).toMatch(/\.popup-simpler:hover[^{]*\{[^}]*background:\s*var\(--gl-surface-2\)/);

    // The header: the grip (Task 9), the Gloss mark (decorative), "Explain", the badge, Simplify, ×.
    const header = container.querySelector('.popup-header') as HTMLElement;
    const mark = header.querySelector('.popup-mark') as SVGElement;
    expect(mark.getAttribute('aria-hidden')).toBe('true');
    expect(mark.getAttribute('focusable')).toBe('false');
    expect(header.firstElementChild!.className).toBe('popup-grip');
  });

  it('CSS uses only var(--gl-*)', async () => {
    // Every custom property used is one of the theme's.
    for (const m of popupCss.matchAll(/var\((--[\w-]+)/g)) expect(m[1]).toMatch(/^--gl-/);
    // Every colour-bearing declaration of the popup's own CSS is made of var(--gl-*) and plain keywords.
    const COLOUR_PROPS = /^(color|background|background-color|background-image|border|border-(top|right|bottom|left)|border-color|outline|outline-color|box-shadow|caret-color|fill|stroke|scrollbar-color|text-decoration-color)$/;
    const ALLOWED = /^(-?[\d.]+(px|%|em|deg|s|ms)?|solid|none|transparent|currentColor|inherit|inset|linear-gradient|in|srgb)$/i;
    const { POPUP_STYLE } = await import('./popupStyle');
    let checked = 0;
    for (const m of POPUP_STYLE.matchAll(/([a-z-]+)\s*:\s*([^;{}]+)[;}]/g)) {
      if (!COLOUR_PROPS.test(m[1]!)) continue;
      checked++;
      const rest = m[2]!
        .replace(/var\(--gl-[\w-]+\)/g, ' ')
        .replace(/color-mix\(/g, ' ')
        .replace(/[(),]/g, ' ')
        .split(/\s+/)
        .filter(Boolean);
      for (const token of rest) expect(token, `${m[1]}: ${m[2]}`).toMatch(ALLOWED);
    }
    expect(checked).toBeGreaterThan(10);
    expect(popupCss).toContain(POPUP_STYLE);
  });
});

// ---- v12 Task 5: motion, scrolling details and accessibility (plan section 12) -------------------

const bodyEl = () => container.querySelector('.popup-body') as HTMLElement;
const newPill = () => container.querySelector('.popup-new') as HTMLButtonElement;
const closing = () => popupEl().classList.contains('closing');

/** linkedom has no layout: give the thread a view height and a content height (changeable). */
function sized(content: number, view = 300): { content: number; view: number } {
  const size = { content, view };
  Object.defineProperty(thread(), 'scrollHeight', { configurable: true, get: () => size.content });
  Object.defineProperty(thread(), 'clientHeight', { configurable: true, get: () => size.view });
  return size;
}

/** linkedom has no layout: every element's offsetTop comes from `top` until the returned undo runs. */
function withOffsets(top: (el: HTMLElement) => number): () => void {
  const proto = (win.HTMLElement as unknown as { prototype: object }).prototype;
  Object.defineProperty(proto, 'offsetTop', {
    configurable: true,
    get(this: HTMLElement) {
      return top(this);
    },
  });
  return () => void delete (proto as Record<string, unknown>).offsetTop;
}

/** The user scrolls the thread (a scroll the popup did not make). */
function userScroll(top: number): void {
  thread().scrollTop = top;
  fire(thread(), 'scroll');
}

afterEach(() => {
  const t = thread() as unknown as Record<string, unknown>;
  delete t.scrollHeight;
  delete t.clientHeight;
});

/** The body of the first `@media (<query>) { … }` block, braces balanced. */
function mediaBlock(css: string, query: string): string {
  const start = css.indexOf(`@media (${query})`);
  expect(start, query).toBeGreaterThanOrEqual(0);
  const open = css.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i);
  }
  throw new Error(`unbalanced @media (${query})`);
}

/** The CSS without its @media and @keyframes blocks: the rules that always apply. */
function plainRules(css: string): string {
  let out = '';
  let i = 0;
  while (i < css.length) {
    const at = css.indexOf('@', i);
    if (at < 0) return out + css.slice(i);
    out += css.slice(i, at);
    let depth = 0;
    let j = css.indexOf('{', at);
    for (; j < css.length; j++) {
      if (css[j] === '{') depth++;
      else if (css[j] === '}' && --depth === 0) break;
    }
    i = j + 1;
  }
  return out;
}

/** Declarations of every rule in `css` whose selector list names `selector` exactly. */
function ruleIn(css: string, selector: string): string {
  return [...css.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter((m) => m[1]!.split(',').map((part) => part.trim()).includes(selector))
    .map((m) => m[2]!)
    .join(';');
}

/**
 * The thread's aria-busy at each change made to the thread's content during `act` (innerHTML set,
 * before/append/remove), in order. linkedom has no reliable synchronous mutation log, so the DOM
 * methods the popup uses are wrapped for the duration.
 */
function busyAtEachChange(act: () => void): string[] {
  const seen: string[] = [];
  const t = thread();
  const record = (node: Node): void => {
    if (node === t || t.contains(node)) seen.push(t.getAttribute('aria-busy') ?? '');
  };
  const restore: [object, string, PropertyDescriptor][] = [];
  for (const [name, kind] of [['innerHTML', 'set'], ['before', 'value'], ['append', 'value'], ['remove', 'value']] as const) {
    let proto: object | null = Object.getPrototypeOf(t);
    while (proto && !Object.getOwnPropertyDescriptor(proto, name)) proto = Object.getPrototypeOf(proto);
    const desc = Object.getOwnPropertyDescriptor(proto!, name)!;
    restore.push([proto!, name, desc]);
    const wrapped: PropertyDescriptor =
      kind === 'set'
        ? {
            ...desc,
            set(this: Node, value: unknown) {
              record(this);
              desc.set!.call(this, value);
            },
          }
        : {
            ...desc,
            value(this: Node, ...args: unknown[]) {
              record(this);
              return (desc.value as (...a: unknown[]) => unknown).apply(this, args);
            },
          };
    Object.defineProperty(proto!, name, wrapped);
  }
  try {
    act();
  } finally {
    for (const [proto, name, desc] of restore.reverse()) Object.defineProperty(proto, name, desc);
  }
  return seen;
}

describe('popup — motion (v12 Task 5)', () => {
  it('open fades and grows 150 ms; close fades 100 ms', () => {
    const always = plainRules(popupCss);
    expect(ruleIn(always, '.popup.visible')).toMatch(/animation:\s*gl-open 150ms/);
    expect(popupCss).toMatch(/@keyframes gl-open\s*\{\s*from\s*\{[^}]*opacity:\s*0;[^}]*transform:\s*scale\(0\.9\d\)/);
    expect(ruleIn(always, '.popup.closing')).toMatch(/animation:\s*gl-close 100ms/);
    // Still drawn while it fades, but it takes no clicks.
    expect(ruleIn(always, '.popup.closing')).toMatch(/display:\s*flex/);
    expect(ruleIn(always, '.popup.closing')).toMatch(/pointer-events:\s*none/);
    // Closing only fades: no movement.
    const close = /@keyframes gl-close\s*\{([^}]*\{[^}]*\})*\s*\}/.exec(popupCss)?.[0] ?? '';
    expect(close).toMatch(/opacity:\s*0/);
    expect(close).not.toMatch(/transform/);

    vi.useFakeTimers();
    try {
      explained();
      popup.close();
      // At once: the session is told (its call cancelled) without waiting for the fade.
      expect(closed).toBe(1);
      expect(popupEl().classList.contains('visible')).toBe(false);
      expect(closing()).toBe(true);
      vi.advanceTimersByTime(99);
      expect(closing()).toBe(true);
      vi.advanceTimersByTime(1);
      expect(closing()).toBe(false);

      // A new open during the fade shows at once, and the old fade's end does not hide it.
      explained();
      popup.close();
      explained();
      expect(closing()).toBe(false);
      vi.advanceTimersByTime(500);
      expect(popupEl().classList.contains('visible')).toBe(true);
      expect(closing()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reduce-motion: no animation, still shimmer, steady caret', () => {
    // Spec "Motion and accessibility": all motion off. Spec "Body": the placeholder lines are still
    // (no shimmer) and the caret steady: both stay drawn, neither moves.
    const reduced = mediaBlock(popupCss, 'prefers-reduced-motion: reduce');
    const always = plainRules(popupCss);
    // Every rule that animates or transitions outside is stopped inside.
    // Each moving rule is stopped by the same property: an animation by `animation: none`, a transition
    // (Task 9's snap back) by `transition: none`.
    const moving = [...always.matchAll(/([^{}]+)\{([^}]*)\}/g)].flatMap((m) => {
      const property = /(?:^|[;\s])(animation|transition):\s*(?!none)/.exec(m[2]!)?.[1];
      return property ? m[1]!.split(',').map((s) => ({ selector: s.trim(), property })) : [];
    });
    expect(moving.map((m) => m.selector)).toEqual(
      expect.arrayContaining(['.popup.visible', '.popup.closing', '.popup-skeleton-line', '.popup-caret', '.popup.snapping']),
    );
    for (const { selector, property } of moving) {
      expect(ruleIn(reduced, selector), selector).toMatch(new RegExp(`${property}:\\s*none`));
    }
    // Closing is instant: nothing left on screen to fade.
    expect(ruleIn(reduced, '.popup.closing')).toMatch(/display:\s*none/);
    // The placeholder lines and the caret are still there, only still.
    for (const selector of ['.popup-skeleton-line', '.popup-caret']) {
      expect(ruleIn(reduced, selector), selector).not.toMatch(/display|opacity|visibility|background|height/);
    }
  });
});

describe('popup — scrolling (v12 Task 5)', () => {
  it('a fresh answer longer than the view keeps its start in view and shows "↓ New"; the pill follows; done hides it (batch A fix, item 4)', () => {
    popup.open(AT, handlers(), view());
    const size = sized(300);
    expect(newPill().hidden).toBe(true);
    popup.appendChunk('Refraction');
    size.content = 1000;
    popup.appendChunk(' is the bending of light.');
    // The answer's first line stays at the top; the text below is announced, not followed.
    expect(thread().scrollTop).toBe(0);
    expect(newPill().hidden).toBe(false);
    expect(newPill().textContent).toBe('↓ New');
    size.content = 1200;
    popup.appendChunk(' It slows down in water.');
    expect(thread().scrollTop).toBe(0);

    newPill().click();
    expect(thread().scrollTop).toBe(900);
    expect(newPill().hidden).toBe(true);
    size.content = 1300;
    popup.appendChunk(' More.');
    expect(thread().scrollTop).toBe(1000); // following now, for the rest of this answer

    // Scrolling up stops following; scrolling back to the bottom by hand turns it on again.
    userScroll(100);
    size.content = 1400;
    popup.appendChunk(' And more.');
    expect(thread().scrollTop).toBe(100);
    expect(newPill().hidden).toBe(false);
    userScroll(1100);
    expect(newPill().hidden).toBe(true);
    size.content = 1500;
    popup.appendChunk(' Still more.');
    expect(thread().scrollTop).toBe(1200);

    // Once the answer is done the pill goes (the bottom fade says there is more), even scrolled up.
    userScroll(0);
    popup.markDone();
    expect(newPill().hidden).toBe(true);
    expect(bodyEl().classList.contains('more-below')).toBe(true);
    userScroll(200);
    expect(newPill().hidden).toBe(true);

    // It floats over the bottom of the thread (it never scrolls away) and is not part of the answer.
    expect(newPill().tagName.toLowerCase()).toBe('button');
    expect(newPill().parentElement).toBe(bodyEl());
    expect(thread().contains(newPill())).toBe(false);
    expect(ruleIn(plainRules(popupCss), '.popup-new')).toMatch(/position:\s*absolute/);

    // A new popup starts without it, at the top.
    size.content = 300;
    popup.open(AT, handlers(), view());
    expect(newPill().hidden).toBe(true);
    expect(thread().scrollTop).toBe(0);
  });

  it('a short answer scrolls nothing and brings no pill (item 4)', () => {
    popup.open(AT, handlers(), view());
    const size = sized(120);
    popup.appendChunk('Short.');
    size.content = 200;
    popup.appendChunk(' Still short.');
    expect(thread().scrollTop).toBe(0);
    expect(newPill().hidden).toBe(true);
    popup.markDone();
    expect(thread().scrollTop).toBe(0);
  });

  it('every scroll is instant: no smooth scrolling anywhere (reduce-motion included)', () => {
    expect(popupCss).not.toMatch(/scroll-behavior:\s*smooth/);
  });
  it('a follow-up scrolls its question to the top, then does not follow its answer (item 4)', () => {
    explained('EXPL');
    const size = sized(1000, 250);
    userScroll(750); // the reader at the end of the explanation
    const restore = withOffsets((el) => (el.className === 'popup-question' ? 1016 : 0));
    try {
      size.content = 1250; // the question and "Thinking…" below the explanation
      popup.beginFollowUp('why?');
      expect(thread().scrollTop).toBe(1000); // the question's line at the top of the view
      expect(newPill().hidden).toBe(true); // nothing below yet
      size.content = 1600;
      popup.appendChunk('Because');
      expect(thread().scrollTop).toBe(1000); // not followed
      expect(newPill().hidden).toBe(false);
      newPill().click(); // the pill turns following on
      size.content = 1700;
      popup.appendChunk(' it bends.');
      expect(thread().scrollTop).toBe(1450);
      popup.markDone();
      expect(newPill().hidden).toBe(true);

      // The next follow-up starts unfollowed again, even though the view was following.
      size.content = 1850;
      popup.beginFollowUp('and then?');
      expect(thread().scrollTop).toBe(1000); // its question at the top (offsetTop 1016 here too)
    } finally {
      restore();
    }
  });

  it('a follow-up that fits in the view scrolls nothing (item 4)', () => {
    explained('EXPL');
    const size = sized(150, 400);
    const restore = withOffsets((el) => (el.className === 'popup-question' ? 120 : 0));
    try {
      size.content = 220;
      popup.beginFollowUp('why?');
      size.content = 300;
      popup.appendChunk('Because it bends.');
      expect(thread().scrollTop).toBe(0);
      expect(newPill().hidden).toBe(true);
    } finally {
      restore();
    }
  });

  it('a follow-up that fits, then the reader scrolls up: a later chunk does not pull the view back (fix round 2, M1)', () => {
    explained('EXPL');
    const size = sized(1000, 300);
    userScroll(700); // the reader at the end
    const restore = withOffsets((el) => (el.className === 'popup-question' ? 800 : 0));
    try {
      popup.beginFollowUp('why?'); // its question fits in the view: nothing scrolled
      expect(thread().scrollTop).toBe(700);
      userScroll(200); // the reader scrolls up to read something else
      size.content = 1500;
      popup.appendChunk('Because it bends, and the answer grows past the view.');
      expect(thread().scrollTop).toBe(200); // the reader's scroll wins
      expect(newPill().hidden).toBe(false);
    } finally {
      restore();
    }
  });

  it("Simplify: the rewritten answer's first line comes to the top once it does not fit (item 4)", () => {
    explained('EXPL');
    popup.beginFollowUp('why?');
    popup.appendChunk('because');
    popup.markDone();
    const size = sized(1500, 300);
    userScroll(1200); // the reader at the end of the follow-up's answer
    const latest = answers()[1]!;
    const restore = withOffsets((el) => (el === latest ? 816 : 0));
    try {
      popup.beginRegenerate('simpler');
      expect(thread().scrollTop).toBe(1200); // the old answer stays where the reader is until replaced
      size.content = 1400;
      popup.appendChunk('Simpler because');
      expect(thread().scrollTop).toBe(800);
      expect(newPill().hidden).toBe(false);
      size.content = 1450;
      popup.appendChunk(' it bends.');
      expect(thread().scrollTop).toBe(800); // not followed
      popup.markDone();
      expect(newPill().hidden).toBe(true);
    } finally {
      restore();
    }
  });

  it("a scroll the browser makes for a shorter text is not the reader's: following stays off (item 4)", () => {
    popup.open(AT, handlers(), view());
    const size = sized(1000);
    popup.appendChunk('Long');
    expect(thread().scrollTop).toBe(0);
    // The content changes and the browser clamps the position (here: it moved to the bottom) before
    // its scroll event; the next chunk notes that position as its own, so the event does not pin.
    thread().scrollTop = 700;
    popup.appendChunk(' text');
    fire(thread(), 'scroll');
    size.content = 1200;
    popup.appendChunk(' more');
    expect(thread().scrollTop).toBe(700);
  });
  it('bottom fade only when there is more', () => {
    popup.open(AT, handlers(), view());
    const size = sized(300);
    popup.appendChunk('short');
    expect(bodyEl().classList.contains('more-below')).toBe(false);
    size.content = 1000;
    popup.appendChunk(' and long');
    expect(bodyEl().classList.contains('more-below')).toBe(true); // its start kept at the top (item 4)
    userScroll(700);
    expect(bodyEl().classList.contains('more-below')).toBe(false);
    userScroll(200);
    expect(bodyEl().classList.contains('more-below')).toBe(true);
    // Once done, the fade is the "more below" signal (no pill).
    userScroll(600);
    popup.markDone();
    expect(bodyEl().classList.contains('more-below')).toBe(true);
    expect(newPill().hidden).toBe(true);

    // Drawn only with the class, in the surface colour, over the thread, never taking a click.
    const always = plainRules(popupCss);
    expect(ruleIn(always, '.popup-body::after')).toMatch(/bottom:\s*0/);
    expect(ruleIn(always, '.popup-body::after')).toMatch(/linear-gradient\([^;]*var\(--gl-surface\)\)/);
    expect(ruleIn(always, '.popup-body::after')).toMatch(/pointer-events:\s*none/);
    expect(ruleIn(always, '.popup-body::after')).toMatch(/opacity:\s*0/);
    expect(ruleIn(always, '.popup-body.more-below::after')).toMatch(/opacity:\s*1/);
    // The hover-only thin scrollbar from Task 4 stays.
    expect(ruleIn(always, '.popup-thread')).toMatch(/scrollbar-width:\s*thin/);
  });
  it('a gap or fade under the quote line, so thread text never shows half a line under it', () => {
    popup.open(AT, handlers(), view());
    sized(1000);
    popup.appendChunk('Refraction');
    expect(quoteEl().hidden).toBe(false);
    // quote line, then the thread's box (which holds the thread and draws the fades)
    expect(quoteEl().nextElementSibling).toBe(bodyEl());
    expect(thread().parentElement).toBe(bodyEl());
    expect(bodyEl().classList.contains('more-above')).toBe(false); // the answer's start kept at the top (item 4)
    userScroll(40);
    expect(bodyEl().classList.contains('more-above')).toBe(true);
    userScroll(0);
    expect(bodyEl().classList.contains('more-above')).toBe(false);
    userScroll(40);
    expect(bodyEl().classList.contains('more-above')).toBe(true);

    // A fade from the surface colour at the thread's top edge, at least its 16 px top padding tall,
    // so a line cut by the edge fades out instead of showing half under the quote.
    const always = plainRules(popupCss);
    const top = ruleIn(always, '.popup-body::before');
    expect(top).toMatch(/top:\s*0/);
    expect(Number(/(?:^|[;\s])height:\s*(\d+)px/.exec(top)?.[1])).toBeGreaterThanOrEqual(16);
    expect(top).toMatch(/linear-gradient\(\s*(180deg,\s*)?var\(--gl-surface\)/);
    expect(top).toMatch(/pointer-events:\s*none/);
    expect(top).toMatch(/opacity:\s*0/);
    expect(ruleIn(always, '.popup-body.more-above::before')).toMatch(/opacity:\s*1/);
  });
});

describe('popup — accessibility (v12 Task 5)', () => {
  it('role=dialog named Explanation; answer in a polite live region', () => {
    popup.open(AT, handlers(), view());
    expect(popupEl().getAttribute('role')).toBe('dialog');
    expect(popupEl().getAttribute('aria-label')).toBe('Explanation');
    expect(popupEl().getAttribute('aria-modal')).toBeNull(); // the page stays usable
    expect(answers()[0]!.closest('[aria-live]')).toBe(thread());
    expect(thread().getAttribute('aria-live')).toBe('polite');
    // Busy while waiting and streaming, so a screen reader reads the answer once it is whole,
    // instead of re-reading it for every chunk (each chunk re-renders the answer).
    expect(thread().getAttribute('aria-busy')).toBe('true');
    popup.appendChunk('Refraction');
    expect(thread().getAttribute('aria-busy')).toBe('true');
    popup.markDone();
    expect(thread().getAttribute('aria-busy')).toBe('false');

    popup.setComposer(THREAD.idle());
    popup.beginFollowUp('why?');
    expect(thread().getAttribute('aria-busy')).toBe('true');
    popup.appendChunk('Because');
    expect(answers()[1]!.closest('[aria-live]')).toBe(thread());
    popup.markDone();
    expect(thread().getAttribute('aria-busy')).toBe('false');

    popup.beginRegenerate('simpler');
    expect(thread().getAttribute('aria-busy')).toBe('true');
    popup.failRegenerate();
    expect(thread().getAttribute('aria-busy')).toBe('false');
    popup.beginFollowUp('again?');
    popup.failFollowUp('again?');
    expect(thread().getAttribute('aria-busy')).toBe('false');
    popup.open(AT, handlers(), view());
    popup.showErrorBanner('the connection closed', null, 'top');
    expect(thread().getAttribute('aria-busy')).toBe('false');
    // The pill is not read out as part of the answer.
    expect(newPill().closest('[aria-live]')).toBeNull();
  });

  it('the live region is not busy when an answer gets its final form, and busy before a new one starts (fix round 1)', () => {
    // Chromium holds live-region events while the region is busy; whether it replays them when busy
    // clears is not established. So the final change of every answer (and of every failure) is made
    // with the region no longer busy, where it is announced once; a new answer's first change is made
    // already busy.
    const finalOnly = (act: () => void, label: string) => {
      const seen = busyAtEachChange(act);
      expect(seen.length, label).toBeGreaterThan(0);
      expect(seen.every((b) => b === 'false'), `${label}: ${seen.join(',')}`).toBe(true);
    };
    const busyOnly = (act: () => void, label: string) => {
      const seen = busyAtEachChange(act);
      expect(seen.length, label).toBeGreaterThan(0);
      expect(seen.every((b) => b === 'true'), `${label}: ${seen.join(',')}`).toBe(true);
    };

    busyOnly(() => popup.open(AT, handlers(), view()), 'open');
    busyOnly(() => popup.appendChunk('Refraction'), 'streaming');
    finalOnly(() => popup.markDone(), 'markDone');
    popup.setComposer(THREAD.idle());

    busyOnly(() => popup.beginFollowUp('why?'), 'beginFollowUp');
    busyOnly(() => popup.appendChunk('Because'), 'follow-up streaming');
    finalOnly(() => popup.markDone(), 'follow-up markDone');

    busyOnly(() => popup.beginRegenerate('simpler'), 'beginRegenerate');
    busyOnly(() => popup.appendChunk('Simpler'), 'Simplify streaming');
    finalOnly(() => popup.markDone(), 'Simplify markDone');

    popup.beginRegenerate('even simpler');
    popup.appendChunk('Even');
    finalOnly(() => popup.failRegenerate(), 'failRegenerate');

    popup.beginFollowUp('and then?');
    popup.appendChunk('half');
    finalOnly(() => popup.failFollowUp('and then?'), 'failFollowUp');

    popup.open(AT, handlers(), view());
    finalOnly(() => popup.markDone(), 'markDone with nothing returned');

    popup.open(AT, handlers(), view());
    popup.appendChunk('Half');
    finalOnly(() => popup.showErrorBanner('the connection closed', null, 'top'), 'top banner');

    // A failed Simplify's and a failed follow-up's banners: each made with the region not busy.
    explained();
    popup.beginRegenerate('simpler');
    popup.appendChunk('Simpler');
    popup.failRegenerate();
    finalOnly(() => popup.showErrorBanner('The Gemini API took too long to answer.', null, 'above-answer'), 'above-answer banner');
    popup.beginFollowUp('why?');
    popup.failFollowUp('why?');
    finalOnly(() => popup.showErrorBanner('The Gemini API took too long to answer.', null, 'thread-end'), 'thread-end banner');

    // The first-run card is announced once too; Try again starts a new answer, busy.
    popup.open(AT, handlers(), view());
    finalOnly(() => popup.showFirstRun(() => undefined, 'https://aistudio.google.com/apikey'), 'first run');
    popup.open(AT, handlers(), view());
    popup.showErrorBanner('The Gemini API took too long to answer.', { label: 'Try again', run: () => undefined }, 'top');
    busyOnly(() => popup.beginRetry(), 'beginRetry');
  });

  it('focus stays on the page for a fresh popup; returns to the page on close after clicking in', () => {
    const pageBox = doc.createElement('textarea'); // the chat's own box, with the caret in it
    doc.body.append(pageBox);
    const calls: string[] = [];
    let pageBoxTakesFocus = true; // false: disabled, hidden or inert by the time the popup closes
    (pageBox as unknown as { focus: () => void }).focus = () => {
      calls.push('page box focused');
      if (pageBoxTakesFocus) active = pageBox;
    };
    const proto = (win.HTMLElement as { prototype: Record<string, unknown> }).prototype;
    const hadFocus = proto.focus;
    proto.focus = function (this: Element) {
      calls.push(`focused ${this.className}`);
    };
    let active: Element | null = pageBox;
    Object.defineProperty(doc, 'activeElement', { configurable: true, get: () => active });
    const blurred: string[] = [];
    const onBlur = (event: Event) => void blurred.push((event.target as Element).className || 'host');
    container.addEventListener('blur', onBlur, true);
    try {
      // A fresh popup takes no focus, and closing it leaves focus alone.
      explained(undefined, false); // the box unopened: nothing in the popup asked for focus
      expect(calls).toEqual([]);
      fire(pageBox, 'keydown', { key: 'Escape' });
      expect(closed).toBe(1);
      expect(calls).toEqual([]);
      expect(blurred).toEqual([]);

      // A click anywhere in it moves focus in (the dialog itself is focusable by click, not by Tab).
      expect(popupEl().getAttribute('tabindex')).toBe('-1');

      // After clicking in, closing gives focus back to the element that had it.
      explained(undefined, false); // the box unopened: nothing in the popup asked for focus
      const closeButton = container.querySelector('.popup-close') as HTMLButtonElement;
      active = container; // focus inside the popup: the document reports its host
      fire(closeButton, 'focusin', { relatedTarget: pageBox });
      fire(popupEl().querySelector('.popup-simpler')!, 'focusin', { relatedTarget: closeButton }); // moving inside
      closeButton.click();
      expect(calls).toEqual(['page box focused']);

      // That element is gone: focus is let go, and nothing else on the page is focused.
      calls.length = 0;
      active = pageBox;
      explained(undefined, false); // the box unopened: nothing in the popup asked for focus
      const gone = doc.createElement('input');
      active = container;
      fire(closeButton, 'focusin', { relatedTarget: gone });
      fire(closeButton, 'keydown', { key: 'Escape' });
      expect(closed).toBe(1 + 1 + 1);
      expect(calls).toEqual([]);
      expect(blurred.length).toBe(1);

      // Clicked in, then back on the page before an outside close: focus is where the user put it.
      blurred.length = 0;
      active = pageBox;
      explained(undefined, false); // the box unopened: nothing in the popup asked for focus
      active = container;
      fire(closeButton, 'focusin', { relatedTarget: pageBox });
      active = pageBox;
      fire(doc.body, 'pointerdown');
      expect(calls).toEqual([]);
      expect(blurred).toEqual([]);

      // Fix round 1 (Minor 3): the element is still there but cannot take focus any more (disabled,
      // hidden, inert): focus does not stay inside the closed popup, it is let go.
      active = pageBox;
      explained(undefined, false); // the box unopened: nothing in the popup asked for focus
      active = container;
      fire(closeButton, 'focusin', { relatedTarget: pageBox });
      pageBoxTakesFocus = false;
      closeButton.click();
      expect(calls).toEqual(['page box focused']);
      expect(blurred.length).toBe(1);
    } finally {
      proto.focus = hadFocus;
      delete (doc as unknown as Record<string, unknown>).activeElement;
      container.removeEventListener('blur', onBlur, true);
      pageBox.remove();
    }
  });

  it('every button ≥ 24 × 24', () => {
    explained();
    popup.setFooter({ short: 'a', full: 'a · b', more: 1 });
    const buttons = [...container.querySelectorAll('button')] as HTMLElement[];
    // Simplify, ×, ⓘ, Send, ↓ New
    expect(buttons.length).toBeGreaterThanOrEqual(5);
    const always = plainRules(popupCss);
    for (const b of buttons) {
      const decls = [...b.classList].map((c) => ruleIn(always, `.${c}`)).join(';');
      const px = (prop: string): number =>
        Math.max(0, ...[...decls.matchAll(new RegExp(`(?:^|[;\\s])${prop}:\\s*(\\d+)px`, 'g'))].map((m) => Number(m[1])));
      expect(Math.max(px('height'), px('min-height')), `${b.className} height`).toBeGreaterThanOrEqual(24);
      expect(Math.max(px('width'), px('min-width')), `${b.className} width`).toBeGreaterThanOrEqual(24);
    }
  });

  it('a 2 px Strong focus ring on every control, on :focus-visible', () => {
    const always = plainRules(popupCss);
    expect(ruleIn(always, '.popup :focus-visible')).toMatch(/outline:\s*2px solid var\(--gl-strong\)/);
    expect(ruleIn(always, '.popup :focus-visible')).toMatch(/outline-offset:\s*\d+px/);
    // The dialog itself takes focus from a click only: no ring around the whole popup.
    expect(ruleIn(always, '.popup:focus')).toMatch(/outline:\s*none/);
    // Nothing else takes the ring away.
    const removers = [...always.matchAll(/([^{}]+)\{([^}]*outline:\s*(none|0)[^}]*)\}/g)].map((m) => m[1]!.trim());
    expect(removers).toEqual(['.popup:focus']);
    // Chrome lets Tab reach the scrolling thread: its ring is drawn inside (the popup's edge would cut
    // an outer one), and the fades do not cover it (visual check).
    expect(ruleIn(always, '.popup-thread:focus-visible')).toMatch(/outline-offset:\s*-2px/);
    expect(ruleIn(always, '.popup-body:has(> .popup-thread:focus-visible)::before')).toMatch(/opacity:\s*0/);
  });

  it('the disabled Simplify is visibly different from the enabled one in light mode', async () => {
    const { TOKENS, contrastRatio } = await import('./theme');
    const always = plainRules(popupCss);
    expect(ruleIn(always, '.popup-simpler')).toMatch(/border:\s*1px solid var\(--gl-control-border\)/);
    expect(ruleIn(always, '.popup-simpler')).toMatch(/\bcolor:\s*var\(--gl-text\)/);
    // Not by colour alone: a dashed, lighter outline and muted words.
    const disabled = ruleIn(always, '.popup-simpler[aria-disabled="true"]');
    expect(disabled).toMatch(/border-style:\s*dashed/);
    expect(disabled).toMatch(/border-color:\s*var\(--gl-border\)/);
    expect(disabled).toMatch(/\bcolor:\s*var\(--gl-muted\)/);
    for (const mode of ['light', 'dark'] as const) {
      expect(contrastRatio(TOKENS[mode].controlBorder, TOKENS[mode].border), mode).toBeGreaterThan(1.5);
      expect(TOKENS[mode].muted).not.toBe(TOKENS[mode].text);
    }
    // Its tooltip still says when it will be available.
    popup.open(AT, handlers(), view());
    popup.setSimplerButton({ visible: true, enabled: false, label: 'Simplify', title: 'Available when this explanation finishes' });
    const simpler = container.querySelector('.popup-simpler') as HTMLButtonElement;
    expect(simpler.getAttribute('aria-disabled')).toBe('true');
    expect(simpler.title).toBe('Available when this explanation finishes');
  });

  it('the ⓘ button keeps the popup font, and its hover pill is even on both sides with "+N more" (Task 4 review)', () => {
    const always = plainRules(popupCss);
    expect(ruleIn(always, '.popup-info')).toMatch(/font:\s*inherit/);
    const withMore = ruleIn(always, '.popup-info:has(.popup-context-more:not([hidden]))');
    expect(withMore).toMatch(/padding:\s*0 6px;/);
    // The icon stays where it was without "+N more" (it moved right by the added left padding).
    expect(withMore).toMatch(/margin-left:\s*-6px/);
  });
});

// ---- v12 Task 6: the follow-up box, hidden until asked (plan section 11, conflicts 4 and 8) -------

/** Runs `act` with every element focus() call recorded by class name. */
function focusCalls(act: () => void): string[] {
  const calls: string[] = [];
  const proto = (win.HTMLElement as { prototype: Record<string, unknown> }).prototype;
  const had = proto.focus;
  proto.focus = function (this: Element) {
    calls.push(this.className);
  };
  try {
    act();
  } finally {
    proto.focus = had;
  }
  return calls;
}

/** Types into the box as the user would: the value, then its input event. */
function type(text: string): void {
  input().value = text;
  fire(input(), 'input');
}

describe('popup — the follow-up box hidden until asked (v12 Task 6)', () => {
  it('loading, streaming: the context line only (no button, no box)', () => {
    popup.open(AT, handlers(), view());
    popup.setComposer(THREAD.loading());
    expect(footerMode()).toBe('hidden');
    expect((container.querySelector('.popup-context') as HTMLElement).hidden).toBe(false); // "Reading the chat…"
    popup.appendChunk('Refraction');
    expect(footerMode()).toBe('hidden');
  });

  it('answer finished, nothing asked: an outlined Ask a follow-up pill with a speech bubble, at the right end of the context row', () => {
    explained(undefined, false);
    expect(footerMode()).toBe('button');
    const ask = askButton();
    expect(ask.textContent!.trim()).toBe('Ask a follow-up');
    expect(ask.type).toBe('button');
    // The icon is drawn, decorative, in currentColor; the words name the button.
    const bubble = ask.querySelector('svg')!;
    expect(bubble.getAttribute('aria-hidden')).toBe('true');
    expect(bubble.getAttribute('focusable')).toBe('false');
    expect(bubble.querySelector('path')!.getAttribute('stroke')).toBe('currentColor');
    // The right end of the row that holds the context line (and outside it: an empty line can hide).
    const row = ask.parentElement!;
    expect(row.lastElementChild).toBe(ask);
    expect(row.contains(container.querySelector('.popup-context'))).toBe(true);
    expect(container.querySelector('.popup-context')!.contains(ask)).toBe(false);
    const always = plainRules(popupCss);
    expect(ruleIn(always, '.popup-ask')).toMatch(/border:\s*1px solid var\(--gl-control-border\)/);
    expect(ruleIn(always, '.popup-ask')).toMatch(/border-radius:\s*999px/);
    expect(ruleIn(always, '.popup-ask')).toMatch(/margin-left:\s*auto/);
    expect(ruleIn(always, '.popup-button')).toMatch(/(?:^|[;\s])height:\s*28px/);
    expect(ruleIn(always, '.popup-ask:hover')).toMatch(/background:\s*var\(--gl-surface-2\)/);
  });

  it('clicking it opens the box, focused, with a Strong outline and the Send arrow inside', () => {
    explained(undefined, false);
    const calls = focusCalls(() => askButton().click());
    expect(footerMode()).toBe('box');
    expect(calls).toEqual(['popup-input']);
    expect(input().placeholder).toBe('Ask a follow-up question…');
    expect(composerEl().contains(send())).toBe(true);
    const always = plainRules(popupCss);
    // Surface 2; controlBorder when not focused, Strong when focused; grows to 4 lines, then scrolls.
    expect(ruleIn(always, '.popup-input')).toMatch(/background:\s*var\(--gl-surface-2\)/);
    expect(ruleIn(always, '.popup-input')).toMatch(/border:\s*1px solid var\(--gl-control-border\)/);
    expect(ruleIn(always, '.popup-input:focus')).toMatch(/border-color:\s*var\(--gl-strong\)/);
    expect(ruleIn(always, '.popup-input')).toMatch(/field-sizing:\s*content/);
    expect(ruleIn(always, '.popup-input')).toMatch(/max-height:\s*calc\(4 \* 1\.4em/);
    // The arrow sits inside the box: over its padding, at its bottom right.
    expect(ruleIn(always, '.popup-composer')).toMatch(/position:\s*relative/);
    expect(ruleIn(always, '.popup-send')).toMatch(/position:\s*absolute/);
  });

  it('Enter on the button opens the box with focus', () => {
    for (const key of ['Enter', ' ']) {
      explained(undefined, false);
      const seen: string[] = [];
      const onPage = () => void seen.push(key);
      doc.addEventListener('keydown', onPage);
      let event!: Event;
      const calls = focusCalls(() => (event = fire(askButton(), 'keydown', { key })));
      doc.removeEventListener('keydown', onPage);
      expect(footerMode(), key).toBe('box');
      expect(calls, key).toEqual(['popup-input']);
      // No click follows and no space is typed into the box; the page never sees the key.
      expect(event.defaultPrevented, key).toBe(true);
      expect(seen, key).toEqual([]);
      expect(input().value, key).toBe('');
    }
  });

  it('/ opens the box only when the popup has focus', () => {
    explained(undefined, false);
    const seen: string[] = [];
    const onPage = (event: Event) => void seen.push((event.target as Element).className || 'body');
    doc.addEventListener('keydown', onPage);
    try {
      // Focus on the page (the site's own "/" shortcut): nothing happens here.
      const pageBox = doc.createElement('textarea');
      pageBox.className = 'page-box';
      doc.body.append(pageBox);
      const onBody = fire(doc.body, 'keydown', { key: '/' });
      const inPageBox = fire(pageBox, 'keydown', { key: '/' });
      pageBox.remove();
      expect(footerMode()).toBe('button');
      expect(onBody.defaultPrevented || inPageBox.defaultPrevented).toBe(false);
      expect(seen).toEqual(['body', 'page-box']);

      // With a modifier it is not the shortcut.
      fire(container.querySelector('.popup-simpler')!, 'keydown', { key: '/', ctrlKey: true });
      expect(footerMode()).toBe('button');

      // Focus in the popup (a key event's target is the focused element): the box opens, focused,
      // and the "/" is neither typed nor seen by the page.
      seen.length = 0;
      let event!: Event;
      const calls = focusCalls(() => (event = fire(container.querySelector('.popup-simpler')!, 'keydown', { key: '/' })));
      expect(footerMode()).toBe('box');
      expect(calls).toEqual(['popup-input']);
      expect(event.defaultPrevented).toBe(true);
      expect(seen).toEqual([]);

      // In the box, "/" is just a character (not taken, and the page still never sees it).
      const inBox = fire(input(), 'keydown', { key: '/' });
      expect(inBox.defaultPrevented).toBe(false);
      expect(seen).toEqual([]);

      // While the answer is still loading there is nothing to open, and the "/" is still kept from the
      // page (Task 16a fix 1: never typed into the site's composer; the phases are in popupPageKeys.test.ts).
      popup.open(AT, handlers(), view());
      popup.setComposer(THREAD.loading());
      const early = fire(popupEl(), 'keydown', { key: '/' });
      expect(footerMode()).toBe('hidden');
      expect(early.defaultPrevented).toBe(true);
      expect(seen).toEqual([]);
    } finally {
      doc.removeEventListener('keydown', onPage);
    }
  });

  it('Esc in an empty box closes the box, not the popup', () => {
    explained(); // the box opened from its button
    let event!: Event;
    const calls = focusCalls(() => (event = fire(input(), 'keydown', { key: 'Escape' })));
    expect(closed).toBe(0);
    expect(popupEl().classList.contains('visible')).toBe(true);
    expect(footerMode()).toBe('button');
    expect(calls).toEqual(['popup-button popup-ask']); // focus goes back to the button (ruling 7)
    expect(event.defaultPrevented).toBe(false);
    // A box holding only spaces holds nothing to lose either; it reopens empty.
    askButton().click();
    type('   ');
    fire(input(), 'keydown', { key: 'Escape' });
    expect(footerMode()).toBe('button');
    askButton().click();
    expect(input().value).toBe('');
    // Escape elsewhere in the popup still closes it (unchanged).
    fire(container.querySelector('.popup-simpler')!, 'keydown', { key: 'Escape' });
    expect(closed).toBe(1);
  });

  it('a click elsewhere in the popup closes an empty box; the button comes back', () => {
    explained();
    fire(thread(), 'click');
    expect(footerMode()).toBe('button');
    expect(closed).toBe(0);
    // A click in the box itself (or on its arrow) keeps it.
    askButton().click();
    fire(input(), 'click');
    send().click();
    expect(footerMode()).toBe('box');
  });

  it('a draft survives Esc and a click elsewhere', () => {
    explained();
    type('why does it bend?');
    fire(input(), 'keydown', { key: 'Escape' });
    expect(closed).toBe(0);
    expect(footerMode()).toBe('box');
    fire(thread(), 'click');
    fire(container.querySelector('.popup-header')!, 'click');
    expect(footerMode()).toBe('box');
    expect(input().value).toBe('why does it bend?');
    // Typed in: v10's sticky close holds, so an outside click keeps the draft too.
    fire(doc.body, 'pointerdown');
    expect(closed).toBe(0);
    expect(input().value).toBe('why does it bend?');
  });

  it('opening an empty box does not make the popup sticky (ruling 1)', () => {
    explained();
    fire(doc.body, 'pointerdown');
    expect(closed).toBe(1);
  });

  it('after a question was sent the box stays open for the rest of this popup', () => {
    explained();
    type('why?');
    popup.beginFollowUp('why?');
    popup.setComposer(THREAD.asking());
    expect(footerMode()).toBe('box');
    popup.appendChunk('Because');
    popup.markDone();
    popup.setComposer(threadAfter(DONE0, { type: 'ask', question: 'why?' }, { type: 'done', request: 1, text: 'Because' }));
    expect(footerMode()).toBe('box');
    fire(thread(), 'click'); // empty box, but a question was sent
    expect(footerMode()).toBe('box');
    // A failed follow-up too: its question comes back into the box, which stays.
    popup.beginFollowUp('and then?');
    popup.failFollowUp('and then?');
    popup.setComposer(THREAD.idle());
    expect(footerMode()).toBe('box');
    expect(input().value).toBe('and then?');
  });

  it('Esc in an empty box after a send closes the popup', () => {
    explained();
    type('why?');
    popup.beginFollowUp('why?');
    popup.appendChunk('Because');
    popup.markDone();
    popup.setComposer(THREAD.idle());
    expect(input().value).toBe('');
    fire(input(), 'keydown', { key: 'Escape' });
    expect(closed).toBe(1);
  });

  it('an error (the failed first explanation): no button, no box', () => {
    popup.open(AT, handlers(), view());
    popup.setComposer(THREAD.loading());
    popup.showErrorBanner('quota exceeded', null, 'top');
    popup.setComposer(THREAD.failed());
    expect(footerMode()).toBe('hidden');
    fire(popupEl(), 'keydown', { key: '/' });
    expect(footerMode()).toBe('hidden');
  });

  it('Simplify pressed: unchanged, and Simplify never opens the box', () => {
    explained(undefined, false);
    (container.querySelector('.popup-simpler') as HTMLButtonElement).click();
    popup.beginRegenerate('simpler');
    popup.setComposer(THREAD.regenerating());
    expect(footerMode()).toBe('button');
    popup.appendChunk('Simpler');
    popup.markDone();
    popup.setComposer(THREAD.idle());
    expect(footerMode()).toBe('button');

    // With a draft in the box, Simplify leaves the box and the draft alone.
    askButton().click();
    type('a draft');
    (container.querySelector('.popup-simpler') as HTMLButtonElement).click();
    popup.beginRegenerate('even simpler');
    popup.setComposer(THREAD.regenerating());
    expect(footerMode()).toBe('box');
    expect(input().value).toBe('a draft');
  });

  it('Escape on the Send arrow follows the box rule: a draft stays, an empty box closes (fix 1)', () => {
    explained();
    type('a draft');
    const seen: string[] = [];
    const onPage = () => void seen.push('page');
    doc.addEventListener('keydown', onPage);
    try {
      fire(send(), 'keydown', { key: 'Escape' });
      expect(closed).toBe(0);
      expect(popupEl().classList.contains('visible')).toBe(true);
      expect(footerMode()).toBe('box');
      expect(input().value).toBe('a draft');
      expect(seen).toEqual([]); // isolated like the box: the page never sees it

      // Empty and never sent from: the box closes and focus goes back to the pill.
      type('');
      const calls = focusCalls(() => fire(send(), 'keydown', { key: 'Escape' }));
      expect(closed).toBe(0);
      expect(footerMode()).toBe('button');
      expect(calls).toEqual(['popup-button popup-ask']);
      expect(seen).toEqual([]);

      // Empty after a send: the popup closes, as from the box.
      askButton().click();
      popup.beginFollowUp('why?');
      popup.markDone();
      popup.setComposer(THREAD.idle());
      fire(send(), 'keydown', { key: 'Escape' });
      expect(closed).toBe(1);
    } finally {
      doc.removeEventListener('keydown', onPage);
    }
  });

  it('a failed question comes back over a box holding only spaces (fix 2)', () => {
    explained();
    popup.beginFollowUp('why?');
    type('   ');
    popup.failFollowUp('why?');
    expect(input().value).toBe('why?');
    expect(send().disabled).toBe(false);
  });

  it('a typed-then-cleared box closed again leaves nothing to lose: not sticky (fix 3)', () => {
    explained();
    type('w');
    type('');
    fire(input(), 'keydown', { key: 'Escape' });
    expect(footerMode()).toBe('button');
    fire(doc.body, 'pointerdown');
    expect(closed).toBe(1);

    // The same after a click elsewhere in the popup closed it.
    explained();
    type('w');
    type('');
    fire(thread(), 'click');
    expect(footerMode()).toBe('button');
    fire(doc.body, 'pointerdown');
    expect(closed).toBe(1 + 1);

    // A draft, or a sent question, keeps it sticky (v10).
    explained();
    type('a draft');
    fire(input(), 'keydown', { key: 'Escape' });
    fire(doc.body, 'pointerdown');
    expect(closed).toBe(2);
    explained(); // the re-open closes the sticky one
    popup.beginFollowUp('why?');
    popup.markDone();
    popup.setComposer(THREAD.idle());
    fire(thread(), 'click');
    fire(doc.body, 'pointerdown');
    expect(closed).toBe(3);
  });

  it('the arrow is faded while empty', () => {
    explained();
    // A filled Strong pill holding an arrow icon, named Send.
    expect(send().getAttribute('aria-label')).toBe('Send');
    expect(send().querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    const always = plainRules(popupCss);
    expect(ruleIn(always, '.popup-send')).toMatch(/background:\s*var\(--gl-strong\)/);
    expect(ruleIn(always, '.popup-send')).toMatch(/border-radius:\s*999px/);
    expect(ruleIn(always, '.popup-send:disabled')).toMatch(/opacity:\s*0\.\d+/);
    // Faded (disabled) while the box is empty, also after a question was sent (conflict 4).
    expect(send().disabled).toBe(true);
    type('   ');
    expect(send().disabled).toBe(true);
    type('why?');
    expect(send().disabled).toBe(false);
    popup.beginFollowUp('why?');
    popup.setComposer(THREAD.asking());
    expect(send().disabled).toBe(true);
    type('next');
    expect(send().disabled).toBe(true); // typed, but sending waits for the answer
    popup.markDone();
    popup.setComposer(THREAD.idle());
    expect(send().disabled).toBe(false);
    type('');
    expect(send().disabled).toBe(true);
    // A failed follow-up's question comes back: the arrow is ready again.
    popup.beginFollowUp('why?');
    popup.failFollowUp('why?');
    popup.setComposer(THREAD.idle());
    expect(send().disabled).toBe(false);
  });

  it('a new popup starts with the button again', () => {
    explained();
    type('why?');
    popup.beginFollowUp('why?');
    popup.markDone();
    popup.setComposer(THREAD.idle());
    expect(footerMode()).toBe('box');
    explained(undefined, false);
    expect(footerMode()).toBe('button');
    askButton().click();
    fire(input(), 'keydown', { key: 'Escape' }); // nothing sent in this popup: closes the box only
    expect(closed).toBe(1); // only the re-open's close of the first popup
    expect(footerMode()).toBe('button');
  });

  it('a follow-up sent from the newly opened box: its question comes to the top (item 4; was ruling 5, followed)', () => {
    explained('EXPL', false);
    const size = sized(1000, 300);
    userScroll(700);
    askButton().click();
    size.view = 220; // the box took room from the thread: no scroll event
    type('why?');
    const restore = withOffsets((el) => (el.className === 'popup-question' ? 1016 : 0));
    try {
      size.content = 1100;
      popup.beginFollowUp('why?');
      expect(thread().scrollTop).toBe(1000);
      expect(newPill().hidden).toBe(true);
    } finally {
      restore();
    }
  });
});

// ---- v12 Task 7: error banners, Try again, the first-run card (plan sections 5 and 8) --------------

const banner = () => container.querySelector('.popup-banner') as HTMLElement | null;
const footerEl = () => container.querySelector('.popup-footer') as HTMLElement;
const firstRun = () => container.querySelector('.popup-first-run') as HTMLElement | null;
const KEY_URL = 'https://aistudio.google.com/apikey';
const BAD_KEY = 'The Gemini API rejected the key. Paste a fresh key from Google AI Studio in settings.';

/** A popup whose first explanation failed, with a Try again banner; returns the press count. */
function failedFirst(): { presses: () => number } {
  let presses = 0;
  popup.open(AT, handlers(), view());
  popup.setComposer(THREAD.loading());
  popup.showErrorBanner('The Gemini API took too long to answer.', { label: 'Try again', run: () => void presses++ }, 'top');
  popup.setComposer(THREAD.failed());
  return { presses: () => presses };
}

describe('popup — error banners (v12 Task 7)', () => {
  it("the banner's sentence and button are text, never HTML", () => {
    popup.open(AT, handlers(), view());
    popup.showErrorBanner('<b>bold</b> & <img src=x onerror=alert(1)>', { label: '<i>Go</i>', run: () => undefined }, 'top');
    const b = banner()!;
    expect(b.querySelector('.popup-banner-text')!.textContent).toBe('<b>bold</b> & <img src=x onerror=alert(1)>');
    expect(b.querySelector('.popup-banner-action')!.textContent).toBe('<i>Go</i>');
    expect(b.querySelector('b, img, i')).toBeNull();
  });

  it('the error banner has no Ask a follow-up button', () => {
    failedFirst();
    expect(footerMode()).toBe('hidden');
    const buttons = [...banner()!.querySelectorAll('button')];
    expect(buttons.map((el) => el.textContent)).toEqual(['Try again']);
    expect(container.textContent).not.toContain('Ask a follow-up question'); // nor the box (its placeholder is an attribute)
    expect(askButton().hidden).toBe(true);
    // Simplify stays hidden on it (conflict 2): it is hidden until the session shows it.
    expect((container.querySelector('.popup-simpler') as HTMLElement).hidden).toBe(true);
  });

  it('the look: Surface 2, a warning icon, the sentence bold in text colour, a filled Strong action (no colour)', () => {
    failedFirst();
    const b = banner()!;
    expect(rule('.popup-banner')).toMatch(/background:\s*var\(--gl-surface-2\)/);
    const icon = b.querySelector('svg')!;
    expect(icon.getAttribute('aria-hidden')).toBe('true');
    expect(icon.getAttribute('focusable')).toBe('false');
    expect(icon.innerHTML).toContain('currentColor');
    expect(rule('.popup-banner-text')).toMatch(/font-weight:\s*600/);
    expect(rule('.popup-banner-text')).toMatch(/color:\s*var\(--gl-text\)/);
    const action = b.querySelector('.popup-banner-action') as HTMLElement;
    expect(action.classList.contains('popup-button')).toBe(true);
    expect(action.classList.contains('popup-strong')).toBe(true);
    expect(rule('.popup-strong')).toMatch(/background:\s*var\(--gl-strong\)/);
    expect(rule('.popup-strong')).toMatch(/color:\s*var\(--gl-strong-text\)/);
  });

  it('with no action there is no button; the action runs once per click', () => {
    popup.open(AT, handlers(), view());
    popup.showErrorBanner('Gloss-AI was updated. Reload this tab to keep using it.', null, 'top');
    expect(banner()!.querySelector('button')).toBeNull();

    const { presses } = failedFirst();
    (banner()!.querySelector('button') as HTMLButtonElement).click();
    expect(presses()).toBe(1);
  });

  it('the first explanation\'s banner is at the top of the body, with no quote, no answer and no footer', () => {
    popup.open(AT, handlers(), view());
    popup.appendChunk('Half an answ');
    popup.setFooter({ short: 'Whole chat · 3 messages indexed', full: 'Whole indexed chat included · 3 messages indexed' });
    popup.showErrorBanner(BAD_KEY, { label: 'Open settings', run: () => undefined }, 'top');
    expect(thread().firstElementChild).toBe(banner());
    expect(thread().textContent).not.toContain('Half an answ');
    expect(answers()).toHaveLength(0);
    expect(quoteEl().hidden).toBe(true);
    expect(footerEl().hidden).toBe(true); // picture 08: the banner alone
  });

  it("a failed Simplify's banner is right above the answer it was about; a failed follow-up's ends the thread, scrolled to", () => {
    explained('EXPL');
    popup.beginFollowUp('why?');
    popup.appendChunk('because');
    popup.markDone();
    popup.setComposer(THREAD.idle());
    popup.beginRegenerate('simpler');
    popup.failRegenerate();
    popup.showErrorBanner('The Gemini API is having trouble right now. Try again in a moment.', null, 'above-answer');
    expect(banner()!.nextElementSibling).toBe(answers()[1]);
    expect(quoteEl().hidden).toBe(false);
    expect(footerEl().hidden).toBe(false);

    popup.beginFollowUp('and then?');
    expect(banner()).toBeNull(); // a new call clears it
    popup.failFollowUp('and then?');
    popup.showErrorBanner('The Gemini API took too long to answer.', null, 'thread-end');
    expect(thread().lastElementChild).toBe(banner());
    expect(container.querySelectorAll('.popup-banner')).toHaveLength(1);
    expect(input().value).toBe('and then?');
  });

  it('is announced once: inside the polite live region, not busy, and not an alert too', () => {
    failedFirst();
    expect(banner()!.closest('[aria-live]')).toBe(thread());
    expect(thread().getAttribute('aria-live')).toBe('polite');
    expect(thread().getAttribute('aria-busy')).toBe('false');
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it('banner CSS uses only var(--gl-*) and a filled pill at least 28 px tall', () => {
    for (const selector of ['.popup-banner', '.popup-banner-text', '.popup-strong', '.popup-outlined', '.popup-first-run']) {
      expect(rule(selector), selector).not.toBe('');
      expect(rule(selector), selector).not.toMatch(/#[0-9a-f]{3,8}\b|rgb|hsl/i);
    }
    expect(rule('.popup-button')).toMatch(/height:\s*28px/);
  });
});

// ---- Batch B step 0, item 2 (V12-Z2, live): a failed Simplify left the thread scrolled 16 px, so the
// banner's top edge sat under the top fade. After a banner is shown, the whole banner is in view with
// its top edge clear of the fade. linkedom has no layout: offsetTop and offsetHeight are stubbed.

describe('popup — a banner is scrolled fully into view, clear of the fades (batch B step 0, item 2)', () => {
  // Read from the CSS the popup drew (popupCss is set in beforeAll, so a function, not a constant).
  const fadeHeight = (): number =>
    Number(/(?:^|[;\s])height:\s*(\d+)px/.exec(ruleIn(plainRules(popupCss), '.popup-body::before'))?.[1]);

  /** Stubs where each banner and the elements around it sit; returns what to undo. */
  function layout(tops: { banner: number; height: number; other?: number }): () => void {
    const restoreTop = withOffsets((el) => (el.classList.contains('popup-banner') ? tops.banner : (tops.other ?? 16)));
    const proto = (win.HTMLElement as unknown as { prototype: object }).prototype;
    Object.defineProperty(proto, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement) {
        return this.classList.contains('popup-banner') ? tops.height : 0;
      },
    });
    return () => {
      restoreTop();
      delete (proto as Record<string, unknown>).offsetHeight;
    };
  }

  /** The banner's box, relative to what is visible, must lie inside the visible part below the top fade. */
  function expectClearOfFades(view: number, tops: { banner: number; height: number }, atEnd: boolean): void {
    const scrolled = thread().scrollTop;
    const topInView = tops.banner - scrolled;
    // The top fade shows only once the thread is scrolled (more-above); the banner's top is clear of it.
    expect(topInView).toBeGreaterThanOrEqual(scrolled > 1 ? fadeHeight() : 0);
    if (atEnd) expect(tops.banner + tops.height - scrolled).toBeLessThanOrEqual(view); // whole banner in view
  }

  it('the fade the code assumes is the one the CSS draws', () => {
    expect(fadeHeight()).toBe(24);
  });

  it('a failed Simplify with the banner first in the thread: scrolled to the very top, not 16 px down', () => {
    explained();
    const size = sized(1000, 300);
    userScroll(300); // the reader had scrolled down the explanation
    popup.beginRegenerate('Explain · simpler');
    popup.appendChunk('Half');
    popup.failRegenerate();
    const restore = layout({ banner: 16, height: 70 });
    try {
      size.content = 1000;
      popup.showErrorBanner('The Gemini API is having trouble right now.', null, 'above-answer');
      expect(thread().scrollTop).toBe(0);
      expectClearOfFades(300, { banner: 16, height: 70 }, false);
    } finally {
      restore();
    }
  });

  it('a failed Simplify with a quote and earlier turns above the banner: its top edge is a fade below the view top', () => {
    explained('EXPL');
    popup.beginFollowUp('why?');
    popup.appendChunk('because');
    popup.markDone();
    popup.setComposer(THREAD.idle());
    popup.beginRegenerate('Explain · simpler');
    popup.failRegenerate();
    sized(2000, 300);
    const tops = { banner: 900, height: 80 };
    const restore = layout(tops);
    try {
      popup.showErrorBanner('The Gemini API is having trouble right now.', null, 'above-answer');
      expect(thread().scrollTop).toBe(900 - fadeHeight());
      expectClearOfFades(300, tops, true);
      expect(bodyEl().classList.contains('more-above')).toBe(true);
    } finally {
      restore();
    }
  });

  it("a failed follow-up's banner at the end of the thread is whole in the view, not under the bottom fade", () => {
    explained('EXPL');
    popup.beginFollowUp('why?');
    popup.failFollowUp('why?');
    sized(1000, 300); // the banner ends the content: 920 + 64 + the 16 px padding
    const tops = { banner: 920, height: 64 };
    const restore = layout(tops);
    try {
      popup.showErrorBanner('The Gemini API took too long to answer.', null, 'thread-end');
      expect(thread().scrollTop).toBe(700); // as far as the thread goes: the end, which has no fade
      expectClearOfFades(300, tops, true);
      expect(bodyEl().classList.contains('more-below')).toBe(false);
    } finally {
      restore();
    }
  });

  it('a banner taller than the view keeps its top edge clear and runs off the bottom', () => {
    explained('EXPL');
    popup.beginFollowUp('why?');
    popup.failFollowUp('why?');
    sized(1200, 100);
    const tops = { banner: 900, height: 250 };
    const restore = layout(tops);
    try {
      popup.showErrorBanner('The Gemini API took too long to answer.', null, 'thread-end');
      expect(thread().scrollTop).toBe(900 - fadeHeight());
      expectClearOfFades(100, tops, false);
    } finally {
      restore();
    }
  });

  it('the first explanation\'s banner (top) is at the top of the view', () => {
    popup.open(AT, handlers(), view());
    popup.appendChunk('Half an answ');
    sized(1000, 300);
    userScroll(400);
    const restore = layout({ banner: 16, height: 70 });
    try {
      popup.showErrorBanner('the connection closed', null, 'top');
      expect(thread().scrollTop).toBe(0);
    } finally {
      restore();
    }
  });
});

describe('popup — Try again (v12 Task 7)', () => {
  it('Try again after a failed first explanation keeps a draft', () => {
    // M2: whatever the box holds, and the popup's stickiness, survive Try again: the same popup is
    // reused (beginRetry), never re-opened. (In v12 the box is hidden while the first explanation
    // loads, so the draft here is put in directly.)
    const { presses } = failedFirst();
    input().value = 'my draft';
    fire(input(), 'input');
    (banner()!.querySelector('button') as HTMLButtonElement).click();
    expect(presses()).toBe(1);
    popup.beginRetry();
    expect(input().value).toBe('my draft');
    fire(doc.body, 'pointerdown'); // still sticky: an outside click does not close it
    expect(closed).toBe(0);
    popup.appendChunk('Second try');
    popup.markDone();
    popup.setComposer(THREAD.idle());
    expect(input().value).toBe('my draft');
  });

  it('beginRetry removes the banner and shows the loading lines and the footer again, busy', () => {
    failedFirst();
    popup.beginRetry();
    expect(banner()).toBeNull();
    expect(container.querySelector('.popup-skeleton')).not.toBeNull();
    expect(answers()).toHaveLength(1);
    expect(footerEl().hidden).toBe(false);
    expect(thread().getAttribute('aria-busy')).toBe('true');
    popup.appendChunk('Second try');
    expect(quoteEl().hidden).toBe(false);
    expect(answers()[0]!.textContent).toContain('Second try');
  });

  it('a Try again pressed from the keyboard leaves focus in the popup, not on the page', () => {
    const proto = (win.HTMLElement as { prototype: Record<string, unknown> }).prototype;
    const hadFocus = proto.focus;
    const focused: string[] = [];
    proto.focus = function (this: Element) {
      focused.push(this.className);
    };
    let active: Element | null = null;
    // The stub mounts in the document itself, so the popup's root (its getRootNode()) is the document.
    Object.defineProperty(doc, 'activeElement', { configurable: true, get: () => active });
    try {
      failedFirst();
      active = banner()!.querySelector('button');
      popup.beginRetry();
      expect(focused).toEqual(['popup visible']);
      // Not pressed from the keyboard (focus elsewhere): focus is left alone.
      focused.length = 0;
      failedFirst();
      active = doc.body;
      popup.beginRetry();
      expect(focused).toEqual([]);
    } finally {
      proto.focus = hadFocus;
      delete (doc as unknown as Record<string, unknown>).activeElement;
    }
  });
});

describe('popup — the first-run card (v12 Task 7, picture 09)', () => {
  it('the mark, the bold line, the muted line, Open settings (filled) and Get a free key (an outlined link)', () => {
    let opened = 0;
    popup.open(AT, handlers(), view());
    popup.setComposer(THREAD.loading());
    popup.showFirstRun(() => void opened++, KEY_URL);
    popup.setComposer(THREAD.failed());
    const card = firstRun()!;
    expect(thread().contains(card)).toBe(true);
    const mark = card.querySelector('svg')!;
    expect(mark.getAttribute('width')).toBe('32');
    expect(mark.getAttribute('aria-hidden')).toBe('true');
    expect(card.querySelector('.popup-first-run-title')!.textContent).toBe('To explain text, add a free Gemini API key.');
    expect(card.querySelector('.popup-first-run-sub')!.textContent).toBe('It takes about a minute, and the free tier costs nothing.');
    expect(rule('.popup-first-run-title')).toMatch(/font-weight:\s*600/);
    expect(rule('.popup-first-run-sub')).toMatch(/color:\s*var\(--gl-muted\)/);

    const settings = card.querySelector('button') as HTMLButtonElement;
    expect(settings.textContent).toBe('Open settings');
    expect(settings.classList.contains('popup-strong')).toBe(true);
    settings.click();
    expect(opened).toBe(1);

    const link = card.querySelector('a') as HTMLAnchorElement;
    expect(link.textContent).toBe('Get a free key');
    expect(link.getAttribute('href')).toBe(KEY_URL);
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.classList.contains('popup-outlined')).toBe(true);
    expect(rule('.popup-outlined')).toMatch(/border:\s*1px solid var\(--gl-control-border\)/);
  });

  it('no quote, no Ask a follow-up, no box, no footer, no loading lines; not busy', () => {
    popup.open(AT, handlers(), view());
    popup.setComposer(THREAD.loading());
    popup.showFirstRun(() => undefined, KEY_URL);
    popup.setComposer(THREAD.failed());
    expect(quoteEl().hidden).toBe(true);
    expect(footerMode()).toBe('hidden');
    expect(footerEl().hidden).toBe(true);
    expect(container.querySelector('.popup-skeleton')).toBeNull();
    expect(answers()).toHaveLength(0);
    expect(thread().getAttribute('aria-busy')).toBe('false');
  });

  it('a new popup after it starts as usual', () => {
    popup.open(AT, handlers(), view());
    popup.showFirstRun(() => undefined, KEY_URL);
    popup.open(AT, handlers(), view());
    expect(firstRun()).toBeNull();
    expect(footerEl().hidden).toBe(false);
    expect(container.querySelector('.popup-skeleton')).not.toBeNull();
  });
});

// ---- Batch A fix, item 7: a reason it can't explain is information, not a failure ------------------

describe('popup — "can\'t explain this" reasons in the info style (batch A fix, item 7)', () => {
  const REASON = "This is the model's thinking, not its answer, so it isn't explained.";
  /** The ⓘ icon's ring, and the warning triangle's outline. */
  const hasInfoIcon = (el: Element) => el.querySelector('svg > circle[r="6.5"]') !== null;
  const hasWarningIcon = (el: Element) => el.querySelector('svg > path[d^="M8 2.3"]') !== null;
  const css = (selector: string) => ruleIn(plainRules(popupCss), selector);

  it('a refusal: the ⓘ icon, normal-weight text, no warning icon, no button; alone in the body', () => {
    popup.open(AT, { onClose: () => undefined }, view());
    popup.showInfo(REASON);
    const notice = banner()!;
    expect(notice.classList.contains('popup-banner-info')).toBe(true);
    expect(notice.textContent).toBe(REASON);
    expect(hasInfoIcon(notice)).toBe(true);
    expect(hasWarningIcon(notice)).toBe(false);
    expect(notice.querySelector('button')).toBeNull();
    expect(css('.popup-banner-info .popup-banner-text')).toMatch(/font-weight:\s*400/);
    expect(thread().firstElementChild).toBe(notice);
    expect(answers()).toHaveLength(0);
    expect(quoteEl().hidden).toBe(true);
    expect(footerEl().hidden).toBe(true);
    // In the polite live region, like the banner, not busy.
    expect(notice.closest('[aria-live]')).toBe(thread());
    expect(thread().getAttribute('aria-busy')).toBe('false');
  });

  it('a failure still renders the warning banner: the warning icon, bold, not the info class', () => {
    failedFirst();
    const b = banner()!;
    expect(b.classList.contains('popup-banner-info')).toBe(false);
    expect(hasWarningIcon(b)).toBe(true);
    expect(hasInfoIcon(b)).toBe(false);
    expect(css('.popup-banner-text')).toMatch(/font-weight:\s*600/);
  });

  it('the info style uses only theme tokens', () => {
    for (const selector of ['.popup-banner-info .popup-banner-icon', '.popup-banner-info .popup-banner-text']) {
      expect(css(selector), selector).not.toBe('');
      expect(css(selector), selector).not.toMatch(/#[0-9a-f]{3,8}\b|rgb|hsl/i);
    }
    expect(css('.popup-banner-info .popup-banner-icon')).toMatch(/color:\s*var\(--gl-muted\)/);
  });
});

// ---- v12 Task 9: drag, keyboard move, snap back, resize (plan section 10) -------------------------

describe('popup — moving and resizing (Task 9)', () => {
  let frames: Array<(time: number) => void>;
  let undo: Array<() => void>;

  const header = () => container.querySelector('.popup-header') as HTMLElement;
  const title = () => container.querySelector('.popup-title') as HTMLElement;
  const grip = () => container.querySelector('.popup-grip') as HTMLElement;
  const handle = () => container.querySelector('.popup-resize') as HTMLElement;
  const simplify = () => container.querySelector('.popup-simpler') as HTMLButtonElement;
  const closeButton = () => container.querySelector('.popup-close') as HTMLButtonElement;
  const runFrames = (): void => {
    for (const frame of frames.splice(0)) frame(0);
  };
  /** A pointer event of the primary button, at (x, y). */
  const pointer = (target: EventTarget, type: string, x: number, y: number): Event =>
    fire(target, type, { clientX: x, clientY: y, button: 0, pointerId: 1 });
  /** A press at (x, y) on `target`, moved by (dx, dy), and released. */
  function drag(target: EventTarget, x: number, y: number, dx: number, dy: number): Event {
    const down = pointer(target, 'pointerdown', x, y);
    pointer(target, 'pointermove', x + dx / 2, y + dy / 2);
    pointer(target, 'pointermove', x + dx, y + dy);
    pointer(target, 'pointerup', x + dx, y + dy);
    return down;
  }
  /** linkedom has no layout: the popup's layout height, until the test ends. */
  function popupHeight(height: number): void {
    const el = popupEl();
    Object.defineProperty(el, 'offsetHeight', { configurable: true, get: () => height });
    undo.push(() => delete (el as unknown as Record<string, unknown>).offsetHeight);
  }
  function clientSize(width: number, height: number): void {
    const root = doc.documentElement as unknown as Record<string, unknown>;
    Object.defineProperty(root, 'clientWidth', { configurable: true, get: () => width });
    Object.defineProperty(root, 'clientHeight', { configurable: true, get: () => height });
    undo.push(() => {
      delete root.clientWidth;
      delete root.clientHeight;
    });
  }
  const position = () => ({ left: popupEl().style.left, top: popupEl().style.top, bottom: popupEl().style.bottom });

  beforeEach(() => {
    frames = [];
    undo = [];
    win.requestAnimationFrame = (callback: (time: number) => void) => frames.push(callback);
    win.cancelAnimationFrame = (id: number) => {
      frames[id - 1] = () => undefined;
    };
  });

  afterEach(() => {
    popup.close();
    for (const step of undo.splice(0).reverse()) step();
    delete win.requestAnimationFrame;
    delete win.cancelAnimationFrame;
  });

  it('the grip: at the header\'s left, focusable, named "Move"; the resize handle at the corner', () => {
    popup.open(AT, handlers(), view());
    expect(header().firstElementChild).toBe(grip());
    expect(grip().getAttribute('tabindex')).toBe('0');
    expect(grip().getAttribute('aria-label')).toBe('Move');
    expect(grip().getAttribute('role')).toBe('button');
    expect(handle().getAttribute('aria-hidden')).toBe('true');
    expect(handle().parentElement).toBe(popupEl());
    expect(popup.isMoved()).toBe(false);
  });

  it('a drag marks it moved: it moves with the pointer, and the listeners hear it once', () => {
    popupHeight(300);
    let heard = 0;
    const stop = popup.onMoved(() => void heard++);
    popup.open(AT, handlers(), view()); // below: left 10, top 26
    expect(position()).toEqual({ left: '10px', top: '26px', bottom: '' });

    const down = pointer(title(), 'pointerdown', 100, 40);
    expect(down.defaultPrevented).toBe(true); // no text selection, the page's selection untouched
    pointer(title(), 'pointermove', 102, 41); // under 4 px: still a click
    expect(popup.isMoved()).toBe(false);
    expect(position()).toEqual({ left: '10px', top: '26px', bottom: '' });
    pointer(title(), 'pointermove', 150, 90);
    expect(popup.isMoved()).toBe(true);
    expect(popupEl().classList.contains('dragging')).toBe(true);
    expect(position()).toEqual({ left: '60px', top: '76px', bottom: '' });
    pointer(title(), 'pointermove', 160, 100);
    expect(position()).toEqual({ left: '70px', top: '86px', bottom: '' });
    pointer(title(), 'pointerup', 160, 100);
    expect(popupEl().classList.contains('dragging')).toBe(false);
    expect(heard).toBe(1);
    expect(popupEl().getAttribute('data-placement')).toBe('moved');

    // It never leaves the window: 8 px inside.
    drag(title(), 100, 40, -5000, -5000);
    expect(position()).toEqual({ left: '8px', top: '8px', bottom: '' });
    drag(title(), 100, 40, 5000, 5000);
    expect(position()).toEqual({ left: `${1200 - 8 - 420}px`, top: `${800 - 8 - 300}px`, bottom: '' });
    expect(heard).toBe(1); // already moved
    stop();
  });

  it('a moved popup is kept: an outside click and a page Escape do not close it; × does (conflict 11)', () => {
    popupHeight(300);
    explained('EXPL', false);
    drag(header(), 100, 40, 40, 40);
    expect(popup.isMoved()).toBe(true);
    fire(doc.body, 'pointerdown');
    const pageBox = doc.createElement('textarea');
    doc.body.append(pageBox);
    fire(pageBox, 'keydown', { key: 'Escape' });
    pageBox.remove();
    expect(closed).toBe(0);
    expect(popup.isOpen()).toBe(true);
    closeButton().click();
    expect(closed).toBe(1);
  });

  it('a moved popup stays put on a window resize, only pulled back inside it (Review Focus 5)', () => {
    popupHeight(300);
    let reads = 0;
    popup.open({ anchor: at(100, 120), reread: () => (reads++, at(300, 320)) }, handlers(), view());
    drag(header(), 100, 140, 600, 300); // to left 650, top 426
    expect(position()).toEqual({ left: '650px', top: '426px', bottom: '' });
    clientSize(900, 600);
    fire(win as unknown as EventTarget, 'resize');
    runFrames();
    expect(reads).toBe(0); // not placed by its highlight
    // 900 - 8 - 420 = 472; its box is its layout height (300), capped to 60 % of 600 = 360: 600 - 8 - 300 = 292.
    expect(position()).toEqual({ left: '472px', top: '292px', bottom: '' });
    const maxHeight = parseFloat(popupEl().style.maxHeight);
    expect(292 + maxHeight).toBeLessThanOrEqual(600 - 8); // whole on screen, footer included
  });

  it('a click that ends a drag is not a click: an empty box stays open; the next real click works', () => {
    popupHeight(300);
    explained(); // the box was opened from its button, and is empty
    expect(footerMode()).toBe('box');
    drag(header(), 100, 40, 30, 30);
    fire(header(), 'click');
    expect(footerMode()).toBe('box');
    fire(header(), 'click'); // a plain click elsewhere in the popup closes an empty box (Task 6)
    expect(footerMode()).toBe('button');
  });

  it('a press on Simplify or × never starts a drag (Review Focus 2)', () => {
    popupHeight(300);
    let simplified = 0;
    popup.open(AT, handlers({ onSimpler: () => void simplified++ }), view());
    popup.appendChunk('EXPL');
    popup.markDone();
    popup.setSimplerButton({ visible: true, enabled: true, label: 'Simplify', title: '' });
    const before = position();

    const down = drag(simplify(), 300, 40, 40, 30);
    expect(down.defaultPrevented).toBe(false);
    expect(popup.isMoved()).toBe(false);
    expect(position()).toEqual(before);
    simplify().click();
    expect(simplified).toBe(1);

    // On the ×'s own icon (the press lands on the drawing inside the button).
    const icon = closeButton().querySelector('svg') as unknown as EventTarget;
    drag(icon, 400, 40, 40, 30);
    drag(closeButton(), 400, 40, -40, 30);
    expect(popup.isMoved()).toBe(false);
    expect(position()).toEqual(before);
    closeButton().click();
    expect(closed).toBe(1);
  });

  it('double-click restores following: next to its highlight again, placed by it on a resize', () => {
    popupHeight(300);
    let anchor = at(100, 120);
    popup.open({ anchor, reread: () => anchor }, handlers(), view());
    expect(position()).toEqual({ left: '50px', top: '126px', bottom: '' });
    drag(header(), 100, 140, 300, 200);
    expect(popup.isMoved()).toBe(true);

    fire(title(), 'dblclick');
    expect(popup.isMoved()).toBe(false);
    expect(popupEl().getAttribute('data-placement')).toBe('below');
    expect(position()).toEqual({ left: '50px', top: '126px', bottom: '' });
    expect(popupEl().classList.contains('snapping')).toBe(true); // a short glide back (none with reduce-motion)

    // Following again: a resize places it by its highlight.
    anchor = at(300, 320);
    fire(win as unknown as EventTarget, 'resize');
    runFrames();
    expect(position()).toEqual({ left: '50px', top: '326px', bottom: '' });

    // A double-click on a header button is not a snap back.
    drag(header(), 100, 340, 100, 100);
    fire(closeButton(), 'dblclick');
    expect(popup.isMoved()).toBe(true);
  });

  it('keyboard: arrow keys on the grip move it 16 px, unseen by the page; Enter puts it back', () => {
    popupHeight(300);
    popup.open(AT, handlers(), view());
    const seen: string[] = [];
    const listen = (event: Event) => seen.push((event as KeyboardEvent).key);
    doc.addEventListener('keydown', listen);
    const right = fire(grip(), 'keydown', { key: 'ArrowRight' });
    fire(grip(), 'keydown', { key: 'ArrowDown' });
    doc.removeEventListener('keydown', listen);
    expect(right.defaultPrevented).toBe(true); // no page scroll
    expect(seen).toEqual([]);
    expect(popup.isMoved()).toBe(true);
    expect(position()).toEqual({ left: '26px', top: '42px', bottom: '' });
    fire(grip(), 'keydown', { key: 'ArrowUp' });
    fire(grip(), 'keydown', { key: 'ArrowLeft' });
    fire(grip(), 'keydown', { key: 'ArrowLeft' }); // 10 - 16 stops at the margin
    expect(position()).toEqual({ left: '8px', top: '26px', bottom: '' });

    fire(grip(), 'keydown', { key: 'Enter' });
    expect(popup.isMoved()).toBe(false);
    expect(position()).toEqual({ left: '10px', top: '26px', bottom: '' });
    expect(popup.isOpen()).toBe(true); // Enter on the grip never closes or sends anything
  });

  it('Space on the grip acts like Enter: it snaps back, and never scrolls the page (M5)', () => {
    popupHeight(300);
    popup.open(AT, handlers(), view());
    fire(grip(), 'keydown', { key: 'ArrowRight' });
    expect(popup.isMoved()).toBe(true);
    const seen: string[] = [];
    const listen = (event: Event) => seen.push((event as KeyboardEvent).key);
    doc.addEventListener('keydown', listen);
    const space = fire(grip(), 'keydown', { key: ' ' });
    doc.removeEventListener('keydown', listen);
    expect(space.defaultPrevented).toBe(true);
    expect(seen).toEqual([]);
    expect(popup.isMoved()).toBe(false);
    expect(position()).toEqual({ left: '10px', top: '26px', bottom: '' });
    expect(popup.isOpen()).toBe(true);
  });

  it('resize min/max: the corner handle stops at 280 × 200 and at the window edge; not moved, not kept (conflict 12)', () => {
    popupHeight(300);
    let heard = 0;
    const stop = popup.onMoved(() => void heard++);
    popup.open(AT, handlers(), view()); // left 10, top 26, 420 wide
    const down = pointer(handle(), 'pointerdown', 428, 324);
    pointer(handle(), 'pointermove', -572, -676);
    expect(down.defaultPrevented).toBe(true);
    expect(popupEl().style.width).toBe('280px');
    expect(popupEl().style.height).toBe('200px'); // the box follows the pointer exactly while resizing
    pointer(handle(), 'pointerup', -572, -676);
    // On release the dragged height is this popup's MAXIMUM at once (fix round 1, M1): no fixed height.
    expect(popupEl().style.height).toBe('');
    expect(popupEl().style.maxHeight).toBe('200px');
    expect(popupEl().style.width).toBe('280px'); // the width stays exact
    expect(position()).toEqual({ left: '10px', top: '26px', bottom: '' }); // its top left stays
    expect(popup.isMoved()).toBe(false); // a resize alone does not move it
    expect(heard).toBe(0);

    drag(handle(), 290, 226, 5000, 5000);
    expect(popupEl().style.width).toBe(`${1200 - 8 - 10}px`);
    expect(popupEl().style.maxHeight).toBe(`${800 - 8 - 26}px`);

    popupHeight(766);
    drag(handle(), 1190, 790, -700, -400);
    expect(popupEl().style.width).toBe(`${1182 - 700}px`);
    expect(popupEl().style.height).toBe('');
    expect(popupEl().style.maxHeight).toBe(`${766 - 400}px`);

    // Not kept: an outside click still closes it (nothing typed, not moved).
    fire(doc.body, 'pointerdown');
    expect(closed).toBe(1);
    stop();
  });

  it('saved once, when a resize ends (pointerup), never during the drag; a press under 4 px saves nothing', () => {
    popupHeight(300);
    popup.open(AT, handlers(), view());
    pointer(handle(), 'pointerdown', 428, 324);
    pointer(handle(), 'pointermove', 400, 300);
    pointer(handle(), 'pointermove', 380, 280);
    expect(savedSizes).toEqual([]);
    pointer(handle(), 'pointerup', 380, 280);
    expect(savedSizes).toEqual([{ width: 372, height: 256 }]);
    // A click on the corner (no movement) and a cancelled resize save nothing.
    drag(handle(), 382, 282, 1, 1);
    pointer(handle(), 'pointerdown', 382, 282);
    pointer(handle(), 'pointermove', 360, 260);
    pointer(handle(), 'pointercancel', 360, 260);
    expect(savedSizes).toHaveLength(1);
  });

  // Fix round 1, I1 (controller ruling): only an axis the reader actually dragged (4 px or more) is
  // remembered; the other keeps the saved value, or the default for this window when none is saved.
  it('widen only: the saved height is unchanged, or the default maximum when none was saved', () => {
    popupHeight(300);
    popup.open(AT, handlers(), view()); // nothing saved: 420 wide, max 480 (60 % of 800)
    drag(handle(), 428, 324, 100, 2);
    // G2 (the user's answer 2): MAX_HEIGHT (560), not this window's 480 and not the 302 px content height.
    expect(savedSizes).toEqual([{ width: 520, height: 560 }]);
    expect(popupEl().style.width).toBe('520px');
    expect(popupEl().style.maxHeight).toBe('560px'); // anchor top 100 here: 800 - 8 - 126 = 666 of room, so the full 560
    expect(popupEl().style.height).toBe('');

    popup.close();
    remembered = { width: 320, height: 250 };
    savedSizes = [];
    popupHeight(250);
    popup.open(AT, handlers(), view());
    drag(handle(), 328, 274, 80, -3);
    expect(savedSizes).toEqual([{ width: 400, height: 250 }]);
  });

  it('heighten only: the saved width is unchanged, or the default width when none was saved', () => {
    popupHeight(300);
    remembered = { width: 500, height: 300 };
    popup.open(AT, handlers(), view());
    drag(handle(), 508, 324, 2, 60);
    expect(savedSizes).toEqual([{ width: 500, height: 360 }]);
    expect(popupEl().style.width).toBe('500px');
    expect(popupEl().style.maxHeight).toBe('360px');

    popup.close();
    remembered = null;
    savedSizes = [];
    popup.open(AT, handlers(), view());
    drag(handle(), 428, 324, -1, -60);
    expect(savedSizes).toEqual([{ width: 420, height: 240 }]);
    expect(popupEl().style.width).toBe('420px');
  });

  it('G2: with nothing saved, a width-only drag saves 560 in a short window too, and a height-only drag saves 420 in a narrow one', () => {
    clientSize(1200, 500); // 60 % is 300, the old default height
    popupHeight(300);
    popup.open(AT, handlers(), view());
    drag(handle(), 428, 324, 100, 2);
    expect(savedSizes).toEqual([{ width: 520, height: 560 }]);

    popup.close();
    remembered = null;
    savedSizes = [];
    clientSize(560, 800); // 70 % of the width is 392, the old default width
    popupHeight(300);
    popup.open(AT, handlers(), view());
    drag(handle(), 380, 324, 1, 60);
    expect(savedSizes).toHaveLength(1);
    expect(savedSizes[0]!.width).toBe(420);
  });

  it('G2: an axis already saved is kept (width-only keeps the saved height; height-only keeps the saved width)', () => {
    popupHeight(300);
    remembered = { width: 500, height: 300 };
    popup.open(AT, handlers(), view());
    drag(handle(), 508, 324, 60, 2);
    expect(savedSizes).toEqual([{ width: 560, height: 300 }]);
    popup.close();
    savedSizes = [];
    popup.open(AT, handlers(), view());
    drag(handle(), 568, 324, 2, 60);
    expect(savedSizes).toEqual([{ width: 560, height: 360 }]);
  });

  it('a tiny wiggle (a drag, but under 4 px on each axis) saves nothing and keeps the size', () => {
    popupHeight(300);
    remembered = { width: 320, height: 250 };
    popup.open(AT, handlers(), view());
    drag(handle(), 328, 324, 3, 3); // 4.2 px: a drag, yet neither axis moved 4 px
    drag(handle(), 331, 327, -3, 3);
    expect(savedSizes).toEqual([]);
    expect(popupEl().style.width).toBe('320px');
    expect(popupEl().style.maxHeight).toBe('250px');
    expect(popupEl().style.height).toBe('');
  });

  it('a size that is not usable (a window under 216 px tall) is never saved (M2)', () => {
    clientSize(1200, 200);
    popupHeight(150);
    popup.open(AT, handlers(), view());
    drag(handle(), 428, 150, 40, 100); // the box is clamped to the window: under 200 px tall
    expect(savedSizes).toEqual([]);
    expect(remembered).toBeNull();
  });

  it('the next open uses the remembered size: its width, and its height as a MAXIMUM (a short answer stays short)', () => {
    popupHeight(300);
    popup.open(AT, handlers(), view());
    drag(handle(), 428, 324, -100, -50); // 320 × 250, saved on release
    popup.close();
    popup.open(AT, handlers(), view());
    expect(popupEl().getAttribute('data-placement')).toBe('below');
    expect(position()).toEqual({ left: '10px', top: '26px', bottom: '' });
    expect(popupEl().style.width).toBe('320px');
    expect(popupEl().style.maxHeight).toBe('250px');
    expect(popupEl().style.height).toBe(''); // no fixed height: content-sized up to 250, then the thread scrolls
    expect(popup.isMoved()).toBe(false);
  });

  it('clamped to a smaller window for this open only: the saved size is never overwritten', () => {
    remembered = { width: 1000, height: 700 };
    clientSize(800, 500);
    popup.open(AT, handlers(), view());
    expect(popupEl().style.width).toBe(`${800 - 16}px`);
    expect(popupEl().style.maxHeight).toBe(`${500 - 8 - 26}px`); // the room below: the height is a maximum
    clientSize(1200, 800);
    fire(win as unknown as EventTarget, 'resize');
    runFrames();
    expect(popupEl().style.width).toBe('1000px'); // grown back: the saved size returns
    expect(popupEl().style.maxHeight).toBe('700px');
    expect(savedSizes).toEqual([]);
    expect(sizeClears).toBe(0);
    expect(remembered).toEqual({ width: 1000, height: 700 });
  });

  it('a sheet ignores the remembered size and keeps it for later', () => {
    remembered = { width: 320, height: 250 };
    clientSize(400, 800);
    popup.open(AT, handlers(), view());
    expect(popupEl().getAttribute('data-placement')).toBe('sheet');
    expect(popupEl().style.width).toBe('384px');
    expect(popupEl().style.height).toBe('');
    expect(popupEl().style.maxHeight).toBe('320px'); // the sheet's 40 % of 800
    clientSize(1200, 800);
    fire(win as unknown as EventTarget, 'resize');
    runFrames();
    expect(popupEl().style.width).toBe('320px');
    expect(remembered).toEqual({ width: 320, height: 250 });
  });

  it('a bad or missing remembered size gives the default size', () => {
    remembered = null;
    popup.open(AT, handlers(), view());
    expect(popupEl().style.width).toBe('420px');
    expect(popupEl().style.maxHeight).toBe('480px');
  });

  it('double-click on the corner: back to the default size, and the remembered size is cleared', () => {
    popupHeight(300);
    remembered = { width: 320, height: 250 };
    popup.open(AT, handlers(), view());
    expect(popupEl().style.width).toBe('320px');
    const dbl = fire(handle(), 'dblclick');
    expect(sizeClears).toBe(1);
    expect(remembered).toBeNull();
    expect(popupEl().style.width).toBe('420px');
    expect(popupEl().style.maxHeight).toBe('480px');
    expect(popupEl().style.height).toBe('');
    expect(dbl.defaultPrevented).toBe(true);
    // And it stays default next time.
    popup.open(AT, handlers(), view());
    expect(popupEl().style.width).toBe('420px');
  });

  it('a double-click on the corner never snaps back a moved popup or starts a drag; one right after a resize is ignored', () => {
    popupHeight(300);
    remembered = { width: 320, height: 250 };
    popup.open(AT, handlers(), view());
    drag(header(), 100, 40, 100, 100); // moved to 110, 126
    fire(handle(), 'dblclick');
    expect(popup.isMoved()).toBe(true); // not the header's snap back
    expect(position()).toEqual({ left: '110px', top: '126px', bottom: '' });
    expect(popupEl().style.width).toBe('420px'); // default size, where it was put
    expect(sizeClears).toBe(1);

    // A resize, then the quick second click of a double-click: the resize is kept, nothing is cleared.
    drag(handle(), 528, 424, -100, -50);
    expect(savedSizes).toHaveLength(1);
    fire(handle(), 'dblclick');
    expect(sizeClears).toBe(1);
    expect(popupEl().style.width).toBe('320px');
    // While a resize is in progress, a double-click is ignored too.
    pointer(handle(), 'pointerdown', 428, 374);
    pointer(handle(), 'pointermove', 400, 350);
    fire(handle(), 'dblclick');
    expect(sizeClears).toBe(1);
    pointer(handle(), 'pointerup', 400, 350);
  });

  it('a resized popup is placed again next to its highlight on a window resize: its width, its height a maximum (D1 rules)', () => {
    popupHeight(300);
    let anchor = at(100, 120);
    popup.open({ anchor, reread: () => anchor }, handlers(), view());
    expect(position()).toEqual({ left: '50px', top: '126px', bottom: '' });
    drag(handle(), 468, 424, -100, -50); // 320 × 250
    expect(popupEl().style.width).toBe('320px');
    expect(popupEl().style.height).toBe(''); // on release, a maximum (M1)
    expect(popupEl().style.maxHeight).toBe('250px');

    anchor = at(300, 320);
    fire(win as unknown as EventTarget, 'resize');
    runFrames();
    expect(popupEl().getAttribute('data-placement')).toBe('below');
    expect(position()).toEqual({ left: '50px', top: '326px', bottom: '' });
    expect(popupEl().style.width).toBe('320px');
    expect(popupEl().style.height).toBe(''); // from the first re-place on, a maximum
    expect(popupEl().style.maxHeight).toBe('250px');

    // A shorter window: below has 166 px, over the minimum (80 here) but under the saved 250; above has
    // 286. G2 (nit B): with a saved height, the side with more room, so it opens above, at the full 250.
    clientSize(1200, 500);
    fire(win as unknown as EventTarget, 'resize');
    runFrames();
    expect(popupEl().getAttribute('data-placement')).toBe('above');
    expect(popupEl().style.maxHeight).toBe('250px');
    expect(popup.isMoved()).toBe(false);
  });

  it('the footer is never clipped: a resize stops at chrome + 80 px, and a re-place grows a height under it', () => {
    popupHeight(300);
    const stub = (el: Element, height: () => number) => {
      Object.defineProperty(el, 'offsetHeight', { configurable: true, get: height });
      undo.push(() => delete (el as unknown as Record<string, unknown>).offsetHeight);
    };
    const footerEl = container.querySelector('.popup-footer') as HTMLElement;
    stub(header(), () => 44);
    stub(footerEl, () => (composerEl().hidden ? 51 : 97));
    explained('EXPL', false);
    // Top chrome 44 + 2 (borders) = 46, footer 51: the minimum is 46 + 51 + 80 = 177 < 200, so 200 holds.
    drag(handle(), 428, 324, -1000, -1000);
    expect(popupEl().style.maxHeight).toBe('200px');
    expect(popupEl().style.height).toBe('');
    // The box opens: the footer is 97, the minimum 46 + 97 + 80 = 223, and the popup is placed again.
    askButton().click();
    expect(footerMode()).toBe('box');
    expect(popupEl().style.maxHeight).toBe('223px');
    expect(remembered).toEqual({ width: 280, height: 200 }); // the saved size is not overwritten by the growth
    // Resizing now stops at that minimum too.
    pointer(handle(), 'pointerdown', 288, 247);
    pointer(handle(), 'pointermove', -712, -753);
    expect(popupEl().style.height).toBe('223px');
    pointer(handle(), 'pointerup', -712, -753);
    expect(popupEl().style.maxHeight).toBe('223px');
    expect(popupEl().style.width).toBe('280px');
  });

  it('G2 (review I1): a footer line that grows to two lines after open is measured again: the popup is placed again when the thread would fall under its minimum', () => {
    popupHeight(300);
    const stub = (el: Element, height: () => number) => {
      Object.defineProperty(el, 'offsetHeight', { configurable: true, get: height });
      undo.push(() => delete (el as unknown as Record<string, unknown>).offsetHeight);
    };
    const footerEl = container.querySelector('.popup-footer') as HTMLElement;
    stub(header(), () => 44);
    // One line (51) for a short context text, two lines (81) for a long one, as at 280 px wide.
    stub(footerEl, () => (contextText().textContent!.length > 30 ? 81 : 51));
    // Header 46 + footer 51 + 80 = 177: the room below (800 - 8 - 596 = 196) holds it, so it opens below.
    popup.open({ anchor: at(570, 590) }, handlers(), view());
    runFrames();
    expect(popupEl().getAttribute('data-placement')).toBe('below');
    expect(popupEl().style.maxHeight).toBe('196px');
    // A short line that still fits on one line changes nothing.
    popup.setFooter({ short: 'Whole chat', full: 'Whole indexed chat included' });
    runFrames();
    expect(popupEl().getAttribute('data-placement')).toBe('below');
    // Nothing here says the line could be cut (no row is measured): 46 + 81 + 80 = 207 > 196 is the
    // minimum, so it is placed again (above, which has the room).
    popup.setFooter({ short: 'Whole chat · 12 messages indexed · earlier messages may not be loaded', full: 'x' });
    runFrames();
    expect(popupEl().getAttribute('data-placement')).toBe('above');
    expect(Number.parseFloat(popupEl().style.maxHeight)).toBeGreaterThanOrEqual(207);
  });

  // P13 (Task G3, live 2026-12-20): a popup above its highlight was pinned by its TOP after a corner
  // resize, so a footer or an answer that grew later pushed its bottom over the highlight (462 past 413).
  describe('above its highlight, after a corner resize: its bottom edge stays put, over nothing', () => {
    /** Opens at 420 × up to 560 above a highlight at 690-712 (800 high; below has no room): bottom edge 684, box 300 tall. */
    function openAbove(source: PopupAnchorSource = { anchor: at(690, 712) }): void {
      popupHeight(300);
      popup.open(source, handlers(), view());
      expect(popupEl().getAttribute('data-placement')).toBe('above');
      expect(position()).toEqual({ left: '50px', top: '', bottom: '116px' });
    }

    it('made narrower: it still grows upward from just above the highlight', () => {
      openAbove();
      drag(handle(), 468, 682, -140, 0);
      expect(popupEl().style.width).toBe('280px');
      expect(position()).toEqual({ left: '50px', top: '', bottom: '116px' });
      expect(popupEl().style.maxHeight).toBe('560px');
      expect(popupEl().style.height).toBe('');
      expect(popup.isMoved()).toBe(false);
    });

    it('made taller over the highlight: on release the bottom edge is above it again', () => {
      openAbove();
      pointer(handle(), 'pointerdown', 468, 682);
      pointer(handle(), 'pointermove', 468, 782); // the box follows the pointer exactly while dragged
      expect(popupEl().style.height).toBe('400px');
      expect(popupEl().style.top).toBe('384px');
      pointer(handle(), 'pointerup', 468, 782);
      expect(position()).toEqual({ left: '50px', top: '', bottom: '116px' });
      expect(popupEl().style.maxHeight).toBe('400px');
    });

    it('made shorter: its bottom edge stays where it was let go', () => {
      openAbove();
      drag(handle(), 468, 682, 0, -50); // the box is 384-684 and 50 shorter
      // Shortened above its highlight: the bottom edge stays at 684, the top follows (the reader's resize note).
      expect(position()).toEqual({ left: '50px', top: '', bottom: '116px' });
      expect(popupEl().style.maxHeight).toBe('250px');
    });

    it('while shortening above, the bottom edge stays at 684 to the px, the top follows', () => {
      openAbove();
      pointer(handle(), 'pointerdown', 468, 682);
      pointer(handle(), 'pointermove', 468, 632); // 50 up
      expect(popupEl().style.height).toBe('250px');
      expect(popupEl().style.top).toBe('434px'); // 684 - 250
      pointer(handle(), 'pointerup', 468, 632);
    });

    it('shortened below its highlight, the top stays', () => {
      popupHeight(300);
      popup.open({ anchor: at(100, 120) }, handlers(), view());
      expect(popupEl().getAttribute('data-placement')).toBe('below');
      pointer(handle(), 'pointerdown', 468, 424);
      pointer(handle(), 'pointermove', 468, 374);
      expect(popupEl().style.top).toBe('126px');
      expect(popupEl().style.height).toBe('250px');
      pointer(handle(), 'pointerup', 468, 374);
    });

    it('shortened after being moved, the top stays', () => {
      openAbove();
      drag(header(), 100, 400, 100, 20);
      pointer(handle(), 'pointerdown', 568, 702);
      pointer(handle(), 'pointermove', 568, 652);
      expect(popupEl().style.top).toBe('404px');
      expect(popupEl().style.height).toBe('250px');
      pointer(handle(), 'pointerup', 568, 652);
    });

    it('never past the window\'s top: its height is what is left above its bottom edge', () => {
      popupHeight(200);
      popup.open({ anchor: at(250, 780) }, handlers(), view()); // above has 236
      expect(popupEl().getAttribute('data-placement')).toBe('above');
      drag(handle(), 468, 242, -20, 300);
      expect(position().bottom).toBe('556px');
      expect(popupEl().style.maxHeight).toBe('236px');
    });

    it('a moved popup stays by its top left, and one below its highlight too', () => {
      openAbove();
      drag(header(), 100, 400, 100, 20);
      drag(handle(), 568, 702, -50, 0);
      expect(position()).toEqual({ left: '150px', top: '404px', bottom: '' });
      popup.close();
      popup.open({ anchor: at(100, 120) }, handlers(), view());
      drag(handle(), 468, 424, -50, 0);
      expect(position()).toEqual({ left: '50px', top: '126px', bottom: '' });
    });

    it('when the narrower chrome no longer fits above, it is placed afresh, not clipped', () => {
      const footerEl = container.querySelector('.popup-footer') as HTMLElement;
      Object.defineProperty(footerEl, 'offsetHeight', { configurable: true, get: () => (popupEl().style.width === '280px' ? 160 : 50) });
      undo.push(() => delete (footerEl as unknown as Record<string, unknown>).offsetHeight);
      popupHeight(200);
      // Above has 214: enough for 2 + 50 + 80, not for 2 + 160 + 80 = 242. Below has nothing.
      popup.open({ anchor: at(228, 780) }, handlers(), view());
      expect(popupEl().getAttribute('data-placement')).toBe('above');
      drag(handle(), 468, 220, -140, 0);
      expect(popupEl().getAttribute('data-placement')).toBe('overlay'); // neither side holds it (as at open)
      expect(popupEl().style.width).toBe('280px');
    });
  });

  it('P13: the chrome is measured at the width the popup will have (the footer wraps at narrow widths)', () => {
    popupHeight(300);
    const footerEl = container.querySelector('.popup-footer') as HTMLElement;
    Object.defineProperty(footerEl, 'offsetHeight', { configurable: true, get: () => (popupEl().style.width === '280px' ? 130 : 50) });
    undo.push(() => delete (footerEl as unknown as Record<string, unknown>).offsetHeight);
    popup.open(AT, handlers(), view()); // the width it had before: 420
    popup.close();
    // Below has 205: enough for the saved 200 px with one footer line, not for 2 + 130 + 80 = 212 at 280 px.
    remembered = { width: 280, height: 200 };
    popup.open({ anchor: at(561, 581) }, handlers(), view());
    expect(popupEl().style.width).toBe('280px');
    expect(popupEl().getAttribute('data-placement')).toBe('above');
  });

  it('P13: the chrome growing while the corner is dragged re-places nothing; the release takes it in', () => {
    popupHeight(300);
    const footerEl = container.querySelector('.popup-footer') as HTMLElement;
    Object.defineProperty(footerEl, 'offsetHeight', { configurable: true, get: () => (contextText().textContent!.length > 30 ? 240 : 50) });
    undo.push(() => delete (footerEl as unknown as Record<string, unknown>).offsetHeight);
    popup.open({ anchor: at(690, 712) }, handlers(), view());
    pointer(handle(), 'pointerdown', 468, 682);
    pointer(handle(), 'pointermove', 400, 590);
    const during = popupEl().getAttribute('style');
    popup.setFooter({ short: 'A long line that wraps onto several lines at this width', full: 'x' });
    expect(popupEl().getAttribute('style')).toBe(during);
    pointer(handle(), 'pointerup', 400, 590);
    expect(popupEl().getAttribute('data-placement')).toBe('above');
    expect(Number.parseFloat(popupEl().style.maxHeight)).toBe(2 + 240 + 80); // the thread's minimum
    expect(position()).toEqual({ left: '50px', top: '', bottom: '116px' }); // shortened above: the bottom edge stays at 684 (800 - 684)
  });

  // G3 fix round 1 (I1, M1). linkedom has no layout, so this is the footer as Chromium draws it in a 280 px
  // popup: the line on its own row above the button (36), beside it when tight; 23 px of padding and border.
  describe('a long context line in a 280 px popup: it gives way before the placement does', () => {
    const footerEl = () => container.querySelector('.popup-footer') as HTMLElement;
    const stub = (el: Element, height: () => number) => {
      Object.defineProperty(el, 'offsetHeight', { configurable: true, get: height });
      undo.push(() => delete (el as unknown as Record<string, unknown>).offsetHeight);
    };
    /** The line's height in full: 18 px for every 35 characters. */
    const inFull = () => 18 * Math.ceil(contextText().textContent!.length / 35);
    const lineHeight = () => Math.min(inFull(), Number.parseFloat(contextText().style.maxHeight) || Infinity);
    const tight = () => footerEl().classList.contains('tight');
    const rowHeight = () => (askButton().hidden ? lineHeight() : tight() ? 36 : lineHeight() + 8 + 28);
    const LONG = { short: 'x'.repeat(35 * 5), full: 'Everything there is to say' }; // 5 lines: 90
    const thread = () => Number.parseFloat(popupEl().style.maxHeight) - 46 - footerEl().offsetHeight;

    beforeEach(() => {
      remembered = { width: 280, height: 560 };
      popupHeight(200);
      stub(header(), () => 44);
      stub(askButton(), () => (askButton().hidden ? 0 : 28));
      stub(contextText(), lineHeight);
      stub(container.querySelector('.popup-footer-row')!, rowHeight);
      stub(footerEl(), () => 23 + rowHeight() + (composerEl().hidden ? 0 : 8 + 38));
    });

    /** Opened at a highlight, with the first answer done and the footer showing `line`. */
    function answered(anchorAt: PopupAnchorSource, line: { short: string; full: string }): void {
      popup.open(anchorAt, handlers(), view());
      popup.setComposer(THREAD.loading());
      popup.appendChunk('It bends.');
      popup.markDone();
      popup.setComposer(THREAD.idle());
      popup.setFooter(line);
    }

    it('room for it: the whole line, nothing capped', () => {
      clientSize(1200, 800);
      answered({ anchor: at(100, 122) }, LONG);
      expect(popupEl().getAttribute('data-placement')).toBe('below');
      expect(contextText().classList.contains('capped')).toBe(false);
      expect(contextText().style.maxHeight).toBe('');
      expect(footerEl().offsetHeight).toBe(23 + 90 + 8 + 28);
    });

    it('a short window, room for part of it: the same side, the line cut to what fits and scrolling', () => {
      clientSize(1200, 560);
      answered({ anchor: at(262, 284) }, LONG); // below 262, above 248; the whole line needs 46 + 149 + 80 = 275
      expect(popupEl().getAttribute('data-placement')).toBe('below');
      expect(popupEl().style.maxHeight).toBe('262px');
      expect(tight()).toBe(false);
      expect(contextText().classList.contains('capped')).toBe(true);
      expect(contextText().style.maxHeight).toBe('77px'); // 90 - (275 - 262)
      expect(thread()).toBe(80);
    });

    it('not even two lines above the button: both on one row, two lines high, never an overlay', () => {
      clientSize(1200, 440);
      answered({ anchor: at(205, 227) }, LONG); // below 199, above 191; two stacked lines need 46 + 95 + 80 = 221
      expect(popupEl().getAttribute('data-placement')).toBe('below');
      expect(tight()).toBe(true);
      expect(contextText().style.maxHeight).toBe('36px');
      expect(askButton().getAttribute('title')).toBe('Ask a follow-up');
      expect(thread()).toBeGreaterThanOrEqual(80);
      // Room again: the line in full, the button with its words.
      clientSize(1200, 800);
      fire(win as unknown as EventTarget, 'resize');
      runFrames();
      expect(tight()).toBe(false);
      expect(askButton().hasAttribute('title')).toBe(false);
      expect(contextText().style.maxHeight).toBe('');
    });

    it('an overlay (neither side has the minimum): the line is at its least, so it covers no more than it must', () => {
      clientSize(1200, 440);
      answered({ anchor: at(120, 320) }, LONG);
      expect(popupEl().getAttribute('data-placement')).toBe('overlay');
      expect(tight()).toBe(true);
      expect(footerEl().offsetHeight).toBe(23 + 36);
    });

    it('R1: in a short window the overlay is no taller for the line, and changing its footer moves nothing', () => {
      clientSize(546, 300); // 382 px wide: 60 % is 180, the minimum 46 + 59 + 80 = 185
      remembered = null;
      answered({ anchor: at(139, 161) }, LONG);
      expect(popupEl().getAttribute('data-placement')).toBe('overlay');
      expect(popupEl().style.maxHeight).toBe('185px');
      expect(thread()).toBe(80);
      const placed = popupEl().getAttribute('style');
      popup.setFooter({ short: `${LONG.short} and more`, full: LONG.full });
      expect(popupEl().getAttribute('style')).toBe(placed);
    });

    it('R1: a corner resize of an overlay does not grow it for the line either', () => {
      clientSize(1200, 300);
      remembered = { width: 280, height: 200 };
      answered({ anchor: at(139, 161) }, LONG);
      expect(popupEl().getAttribute('data-placement')).toBe('overlay');
      expect(popupEl().style.maxHeight).toBe('200px');
      drag(handle(), 328, 200, 20, 0);
      expect(popupEl().style.width).toBe('300px');
      expect(popupEl().style.maxHeight).toBe('200px');
      drag(handle(), 348, 200, 0, -100);
      expect(popupEl().style.maxHeight).toBe('200px');
    });

    // G3 fix round 2, R2: Chromium makes a scrolling box a Tab stop, so it needs a role and a name.
    it('R2: the line is a named Tab stop while it scrolls, and nothing when it does not', () => {
      const line = contextText();
      const attributes = () => ['role', 'aria-label', 'tabindex'].map((name) => line.getAttribute(name));
      const own = (name: string, get: () => number) => {
        Object.defineProperty(line, name, { configurable: true, get });
        undo.push(() => delete (line as unknown as Record<string, unknown>)[name]);
      };
      own('scrollHeight', inFull);
      own('clientHeight', lineHeight);
      clientSize(1200, 560);
      answered({ anchor: at(262, 284) }, LONG);
      expect(line.classList.contains('capped')).toBe(true);
      expect(attributes()).toEqual(['group', 'Context', '0']);

      // Focus in it, and there is room again: it is no longer a stop, and focus stays in the popup.
      const focused: string[] = [];
      const proto = (win.HTMLElement as { prototype: Record<string, unknown> }).prototype;
      const hadFocus = proto.focus;
      // The stub mounts in the document itself, so the popup's root is the document.
      Object.defineProperty(doc, 'activeElement', { configurable: true, get: () => line });
      proto.focus = function (this: Element) {
        focused.push(this.className);
      };
      try {
        fire(win as unknown as EventTarget, 'resize'); // still capped: nothing is taken away
        runFrames();
        expect(attributes()).toEqual(['group', 'Context', '0']);
        expect(focused).toEqual([]);
        clientSize(1200, 800);
        fire(win as unknown as EventTarget, 'resize');
        runFrames();
        expect(line.classList.contains('capped')).toBe(false);
        expect(attributes()).toEqual([null, null, null]);
        expect(focused).toEqual(['popup visible']);
      } finally {
        proto.focus = hadFocus;
        delete (doc as unknown as Record<string, unknown>).activeElement;
      }
    });

    it('R2: a capped line that fits in its two lines is no Tab stop', () => {
      clientSize(1200, 440);
      answered({ anchor: at(120, 320) }, { short: 'x'.repeat(60), full: 'Everything' });
      expect(popupEl().getAttribute('data-placement')).toBe('overlay');
      expect(tight()).toBe(true);
      expect(contextText().hasAttribute('role')).toBe(false);
      expect(contextText().hasAttribute('tabindex')).toBe(false);
    });

    it('the box growing as it is typed in: the line gives way, the popup does not move', () => {
      clientSize(1200, 560);
      let box = 38;
      stub(footerEl(), () => 23 + rowHeight() + (composerEl().hidden ? 0 : 8 + box));
      answered({ anchor: at(250, 272) }, LONG); // below 274
      askButton().click(); // 23 + 90 + 46 = 159, and 46 + 159 + 80 = 285: the line loses 11
      expect(contextText().style.maxHeight).toBe('79px');
      const at0 = position();
      box = 98;
      const input = container.querySelector('.popup-input') as HTMLTextAreaElement;
      input.value = 'one\ntwo\nthree\nfour';
      fire(input, 'input');
      expect(contextText().style.maxHeight).toBe('36px');
      expect(position()).toEqual(at0);
    });

    it('no loop: the same footer again, or a re-place, gives the same result; the line keeps its scroll', () => {
      clientSize(1200, 560);
      answered({ anchor: at(262, 284) }, LONG);
      const style = popupEl().getAttribute('style');
      contextText().scrollTop = 20;
      for (let i = 0; i < 3; i++) {
        popup.setFooter(LONG);
        fire(win as unknown as EventTarget, 'resize');
        runFrames();
        expect(popupEl().getAttribute('style')).toBe(style);
        expect(contextText().style.maxHeight).toBe('77px');
        expect(contextText().scrollTop).toBe(20);
      }
      popup.setFooter({ ...LONG, short: `${LONG.short}y` });
      expect(contextText().scrollTop).toBe(0); // another line starts at its start
    });

    it('M1: shortened above its highlight, it stays above when the footer arrives, though below has more room', () => {
      clientSize(1200, 800);
      popupHeight(386);
      remembered = { width: 280, height: 560 };
      popup.open({ anchor: at(400, 422) }, handlers(), view()); // above 386, below 364
      expect(popupEl().getAttribute('data-placement')).toBe('above');
      popup.setComposer(THREAD.loading());
      popup.appendChunk('It bends.');
      drag(handle(), 328, 392, 0, -190); // 8-204: let go at 204
      expect(popupEl().style.maxHeight).toBe('200px');
      popup.markDone();
      popup.setComposer(THREAD.idle());
      popup.setFooter(LONG);
      expect(popupEl().getAttribute('data-placement')).toBe('above');
      expect(popupEl().style.maxHeight).toBe('275px'); // the whole line: above has the room
    });
  });

  it('a snap back keeps the size (conflict 12); a drag after a resize is moved and kept', () => {
    popupHeight(300);
    popup.open(AT, handlers(), view());
    drag(handle(), 428, 324, -100, -50); // 320 × 250
    expect(popup.isMoved()).toBe(false);
    drag(header(), 100, 40, 200, 100);
    expect(popup.isMoved()).toBe(true);
    expect(position()).toEqual({ left: '210px', top: '126px', bottom: '' });
    expect(popupEl().style.width).toBe('320px');
    expect(popupEl().style.maxHeight).toBe('250px');
    fire(doc.body, 'pointerdown');
    expect(closed).toBe(0); // moved: kept

    fire(header(), 'dblclick');
    expect(popup.isMoved()).toBe(false);
    expect(position()).toEqual({ left: '10px', top: '26px', bottom: '' });
    expect(popupEl().style.width).toBe('320px');
    expect(popupEl().style.height).toBe('');
    expect(popupEl().style.maxHeight).toBe('250px');
  });

  it('a moved popup keeps its place when the chrome grows (the box opening): the thread gives way', () => {
    popupHeight(300);
    explained('EXPL', false);
    drag(header(), 100, 40, 100, 100);
    const moved = position();
    askButton().click();
    expect(footerMode()).toBe('box');
    expect(position()).toEqual(moved);
    expect(input().value).toBe('');
  });

  it('a sheet (below 480 px) has no drag, no keyboard move and no resize', () => {
    clientSize(400, 700);
    popupHeight(280);
    popup.open(AT, handlers(), view());
    expect(popupEl().getAttribute('data-placement')).toBe('sheet');
    const before = position();
    const down = drag(header(), 100, 600, 50, -100);
    expect(down.defaultPrevented).toBe(false);
    drag(handle(), 390, 690, -50, -50);
    fire(grip(), 'keydown', { key: 'ArrowUp' });
    expect(popup.isMoved()).toBe(false);
    expect(position()).toEqual(before);
    expect(popupEl().style.height).toBe('');
    // Neither the grip nor the handle is shown on a sheet.
    expect(rule('.popup[data-placement="sheet"] .popup-grip')).toMatch(/display:\s*none/);
    expect(rule('.popup[data-placement="sheet"] .popup-resize')).toMatch(/display:\s*none/);
  });

  it('a moved popup in a window narrowed under 480 px becomes the sheet, and comes back where it was', () => {
    popupHeight(300);
    popup.open(AT, handlers(), view());
    drag(header(), 100, 40, 100, 100); // left 110, top 126
    clientSize(400, 700);
    fire(win as unknown as EventTarget, 'resize');
    runFrames();
    expect(popupEl().getAttribute('data-placement')).toBe('sheet');
    expect(popup.isMoved()).toBe(true); // still kept
    clientSize(1200, 800);
    fire(win as unknown as EventTarget, 'resize');
    runFrames();
    expect(popupEl().getAttribute('data-placement')).toBe('moved');
    expect(position()).toEqual({ left: '110px', top: '126px', bottom: '' });
  });

  it('the next popup opens next to its own highlight, not moved; a drag cut short by close leaves nothing', () => {
    popupHeight(300);
    popup.open(AT, handlers(), view());
    pointer(header(), 'pointerdown', 100, 40);
    pointer(header(), 'pointermove', 200, 140);
    popup.close();
    pointer(header(), 'pointermove', 300, 240); // the press ended with the popup
    popup.open(AT, handlers(), view());
    expect(popup.isMoved()).toBe(false);
    expect(popupEl().classList.contains('dragging')).toBe(false);
    expect(popupEl().hasAttribute('data-moved')).toBe(false);
    expect(position()).toEqual({ left: '10px', top: '26px', bottom: '' });
    pointer(header(), 'pointermove', 400, 340);
    expect(position()).toEqual({ left: '10px', top: '26px', bottom: '' });
  });

  it('the header: text not selectable, an open hand, a closed hand while dragging; reduce-motion snaps instantly', () => {
    expect(rule('.popup-header')).toMatch(/user-select:\s*none/);
    expect(rule('.popup-header')).toMatch(/cursor:\s*grab/);
    expect(rule('.popup.dragging .popup-header')).toMatch(/cursor:\s*grabbing/);
    expect(rule('.popup-resize')).toMatch(/cursor:\s*nwse-resize/);
    expect(rule('.popup.snapping')).toMatch(/transition:/);
    const reduced = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n  \}/.exec(popupCss)?.[1] ?? '';
    expect(reduced).toMatch(/\.popup\.snapping\s*\{\s*transition:\s*none;?\s*\}/);
  });
});

// ---- v12 Task 10: following the highlight on scroll (plan section 4; D3 A) ------------------------

describe('popup — following the highlight on scroll (Task 10)', () => {
  let frames: Array<(time: number) => void>;
  let undo: Array<() => void>;
  /** The highlight as the page has it now: what reread() gives (null: it can't be found). */
  let now: PopupAnchor | null;
  let reads: number;

  const header = () => container.querySelector('.popup-header') as HTMLElement;
  const runFrames = (): void => {
    for (const frame of frames.splice(0)) frame(0);
  };
  const pointer = (target: EventTarget, type: string, x: number, y: number): Event =>
    fire(target, type, { clientX: x, clientY: y, button: 0, pointerId: 1 });
  function drag(target: EventTarget, x: number, y: number, dx: number, dy: number): void {
    pointer(target, 'pointerdown', x, y);
    pointer(target, 'pointermove', x + dx, y + dy);
    pointer(target, 'pointerup', x + dx, y + dy);
  }
  function clientSize(width: number, height: number): void {
    const root = doc.documentElement as unknown as Record<string, unknown>;
    Object.defineProperty(root, 'clientWidth', { configurable: true, get: () => width });
    Object.defineProperty(root, 'clientHeight', { configurable: true, get: () => height });
    undo.push(() => {
      delete root.clientWidth;
      delete root.clientHeight;
    });
  }
  const position = () => ({ left: popupEl().style.left, top: popupEl().style.top, bottom: popupEl().style.bottom });
  /** A page scroll: heard by the popup's capture listener on `document`. */
  const scroll = (target: EventTarget = doc): void => void fire(target, 'scroll');
  const source = (start: PopupAnchor): PopupAnchorSource => {
    now = start;
    return { anchor: start, reread: () => (reads++, now) };
  };
  /** Something typed in the box: kept (v10's sticky). */
  function typeDraft(): void {
    input().value = 'draft';
    fire(input(), 'input');
  }

  beforeEach(() => {
    frames = [];
    undo = [];
    reads = 0;
    now = null;
    win.requestAnimationFrame = (callback: (time: number) => void) => frames.push(callback);
    win.cancelAnimationFrame = (id: number) => {
      frames[id - 1] = () => undefined;
    };
  });

  afterEach(() => {
    popup.close();
    for (const step of undo.splice(0).reverse()) step();
    delete win.requestAnimationFrame;
    delete win.cancelAnimationFrame;
  });

  it('one capture, passive scroll listener on document while open; removed on close', () => {
    const added: Array<[string, unknown]> = [];
    const removed: Array<[string, unknown]> = [];
    const add = doc.addEventListener.bind(doc);
    const remove = doc.removeEventListener.bind(doc);
    doc.addEventListener = ((type: string, listener: EventListener, options?: unknown) => {
      added.push([type, options]);
      add(type, listener, options as AddEventListenerOptions);
    }) as typeof doc.addEventListener;
    doc.removeEventListener = ((type: string, listener: EventListener, options?: unknown) => {
      removed.push([type, options]);
      remove(type, listener, options as EventListenerOptions);
    }) as typeof doc.removeEventListener;
    undo.push(() => {
      delete (doc as unknown as Record<string, unknown>).addEventListener;
      delete (doc as unknown as Record<string, unknown>).removeEventListener;
    });
    popup.open(source(at(100, 120)), handlers(), view());
    expect(added.filter(([type]) => type === 'scroll')).toEqual([['scroll', { capture: true, passive: true }]]);
    popup.close();
    expect(removed.filter(([type]) => type === 'scroll')).toEqual([['scroll', { capture: true }]]);
    // Nothing is heard after the close.
    scroll();
    expect(frames).toHaveLength(0);
  });

  it('V12-F1: a fresh popup follows a scroll on the next frame, at most once per frame, keeping its side', () => {
    popup.open(source(at(100, 120)), handlers(), view());
    expect(position()).toEqual({ left: '50px', top: '126px', bottom: '' });
    now = at(60, 80);
    scroll();
    scroll(doc.body); // an inner scroller: heard too
    expect(frames).toHaveLength(1);
    expect(reads).toBe(0);
    runFrames();
    expect(reads).toBe(1);
    expect(position()).toEqual({ left: '50px', top: '86px', bottom: '' });
    expect(closed).toBe(0);
  });

  it('scrolls under 2 px are ignored; they add up', () => {
    popup.open(source(at(100, 120)), handlers(), view());
    now = at(99, 119);
    scroll();
    runFrames();
    expect(position().top).toBe('126px');
    now = at(98, 118); // 2 px from where it was placed
    scroll();
    runFrames();
    expect(position().top).toBe('124px');
  });

  it('keeps its side: opened above its highlight, it stays above while above has room', () => {
    popup.open(source(at(740, 760)), handlers(), view());
    expect(popupEl().getAttribute('data-placement')).toBe('above');
    now = at(400, 420); // the D1 rules would now put it below
    scroll();
    runFrames();
    expect(popupEl().getAttribute('data-placement')).toBe('above');
    expect(position()).toEqual({ left: '50px', top: '', bottom: `${800 - 394}px` });
  });

  it('V12-F2: a fresh popup closes when its highlight scrolls off (the normal close: onClose runs)', () => {
    popup.open(source(at(100, 120)), handlers(), view());
    now = at(-60, -40);
    scroll();
    runFrames();
    expect(popup.isOpen()).toBe(false);
    expect(closed).toBe(1);
  });

  it('a fresh popup whose highlight can\'t be found (collapsed, not re-anchored) closes: never a jump to (0, 0)', () => {
    popup.open(source(at(100, 120)), handlers(), view());
    now = null;
    scroll();
    runFrames();
    expect(closed).toBe(1);
  });

  it('V12-F3 / F7: a kept popup docks to the edge it went off, at its size, then follows again when it returns', () => {
    popup.open(source(at(100, 120)), handlers(), view());
    popup.appendChunk('EXPL');
    popup.markDone();
    popup.setComposer(THREAD.idle());
    askButton().click();
    typeDraft();
    const { width, maxHeight } = popupEl().style;

    now = at(-60, -40);
    scroll();
    runFrames();
    expect(popup.isOpen()).toBe(true);
    expect(popupEl().getAttribute('data-placement')).toBe('docked');
    expect(position()).toEqual({ left: '50px', top: '8px', bottom: '' });
    expect(popupEl().style.width).toBe(width);
    expect(popupEl().style.maxHeight).toBe(maxHeight);

    now = at(900, 920);
    scroll();
    runFrames();
    expect(position()).toEqual({ left: '50px', top: '', bottom: '8px' });

    now = at(300, 320); // back on screen: follows again, on its side (below)
    scroll();
    runFrames();
    expect(popupEl().getAttribute('data-placement')).toBe('below');
    expect(position()).toEqual({ left: '50px', top: '326px', bottom: '' });
    expect(closed).toBe(0);
  });

  it('M2: a kept popup whose highlight can\'t be found docks to the edge nearer where it was last seen', () => {
    popup.open(source(at(100, 120)), handlers(), view());
    popup.appendChunk('EXPL');
    popup.markDone();
    popup.setComposer(THREAD.idle());
    askButton().click();
    typeDraft();
    now = null;
    scroll();
    runFrames();
    expect(popup.isOpen()).toBe(true);
    expect(popupEl().getAttribute('data-placement')).toBe('docked');
    expect(position()).toEqual({ left: '50px', top: '8px', bottom: '' });
    // Seen going off the bottom, then lost: the bottom edge.
    now = at(600, 620);
    scroll();
    runFrames();
    now = at(900, 920);
    scroll();
    runFrames();
    now = null;
    scroll();
    runFrames();
    expect(position()).toEqual({ left: '50px', top: '', bottom: '8px' });
  });

  describe('fix round 2, N1: one trailing re-place REANCHOR_RETRY_MS after a failure', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    });
    afterEach(() => {
      popup.close();
      vi.useRealTimers();
    });

    function keptLost(): void {
      popup.open(source(at(100, 120)), handlers(), view());
      popup.appendChunk('EXPL');
      popup.markDone();
      popup.setComposer(THREAD.idle());
      askButton().click();
      typeDraft();
      now = null; // the Gemini app re-rendered on send, and the re-anchor failed
      scroll();
      runFrames();
      expect(popupEl().getAttribute('data-placement')).toBe('docked');
    }

    it('a failure, no further events, the highlight returns: after the timer the popup follows again', () => {
      keptLost();
      const read = reads;
      now = at(200, 220);
      vi.advanceTimersByTime(249);
      runFrames();
      expect(reads).toBe(read);
      expect(popupEl().getAttribute('data-placement')).toBe('docked');
      vi.advanceTimersByTime(1);
      runFrames();
      expect(reads).toBe(read + 1);
      expect(position()).toEqual({ left: '50px', top: '226px', bottom: '' });
      // Found: nothing more is scheduled.
      vi.advanceTimersByTime(5000);
      runFrames();
      expect(reads).toBe(read + 1);
    });

    it('no retry loop faster than REANCHOR_RETRY_MS while the highlight stays lost; it re-arms only after another failure', () => {
      keptLost();
      const read = reads;
      vi.advanceTimersByTime(249);
      runFrames();
      expect(reads).toBe(read);
      vi.advanceTimersByTime(1);
      runFrames();
      expect(reads).toBe(read + 1);
      expect(closed).toBe(0);
    });

    // Task 15 (M-d, Task 10 N3): each retry's own failure re-armed it, so a kept popup whose highlight
    // stayed lost read every message 4 times a second for as long as it was open. Now the wait doubles
    // after each failed retry, and after RETRIES of them it stops until the page scrolls, resizes or zooms.
    it('backs off while the highlight stays lost (250, 500, 1000, 2000, 4000 ms) and then stops', () => {
      keptLost();
      const read = reads;
      let waited = 0;
      [250, 500, 1000, 2000, 4000].forEach((wait, i) => {
        vi.advanceTimersByTime(wait - 1);
        runFrames();
        expect(reads).toBe(read + i);
        vi.advanceTimersByTime(1);
        runFrames();
        expect(reads).toBe(read + i + 1);
        waited += wait;
      });
      expect(waited).toBe(7750);
      vi.advanceTimersByTime(60_000);
      runFrames();
      expect(reads).toBe(read + 5); // stopped: no reads for as long as nothing happens
      expect(closed).toBe(0);
    });

    it('after it stops, a scroll looks again and, still lost, starts the retries afresh', () => {
      keptLost();
      vi.advanceTimersByTime(60_000);
      runFrames();
      const read = reads;
      scroll();
      runFrames();
      expect(reads).toBe(read + 1);
      vi.advanceTimersByTime(250);
      runFrames();
      expect(reads).toBe(read + 2); // the first retry again, 250 ms after the scroll's failure
    });

    it('found on a later retry: it follows again, and nothing more is scheduled', () => {
      keptLost();
      const read = reads;
      vi.advanceTimersByTime(250 + 500);
      runFrames();
      expect(reads).toBe(read + 2);
      now = at(200, 220);
      vi.advanceTimersByTime(1000);
      runFrames();
      expect(reads).toBe(read + 3);
      expect(position()).toEqual({ left: '50px', top: '226px', bottom: '' });
      vi.advanceTimersByTime(60_000);
      runFrames();
      expect(reads).toBe(read + 3);
    });

    it('close cancels the timer', () => {
      keptLost();
      const read = reads;
      popup.close();
      vi.advanceTimersByTime(1000);
      runFrames();
      expect(reads).toBe(read);
    });

    it('a press in progress when it fires: applied once the press ends (as M4)', () => {
      keptLost();
      const read = reads;
      now = at(200, 220);
      pointer(header(), 'pointerdown', 100, 20);
      vi.advanceTimersByTime(250);
      runFrames();
      expect(reads).toBe(read);
      pointer(header(), 'pointerup', 100, 20);
      runFrames();
      expect(reads).toBe(read + 1);
      expect(position()).toEqual({ left: '50px', top: '226px', bottom: '' });
    });

    it('a fresh popup that closes on a lost highlight arms nothing', () => {
      popup.open(source(at(100, 120)), handlers(), view());
      now = null;
      scroll();
      runFrames();
      expect(closed).toBe(1);
      const read = reads;
      vi.advanceTimersByTime(1000);
      runFrames();
      expect(reads).toBe(read);
    });
  });

  it('I1: a resize or zoom reads the highlight again with force (a failed re-anchor is retried at once); a scroll does not', () => {
    const calls: Array<{ force?: boolean } | undefined> = [];
    now = at(100, 120);
    popup.open({ anchor: at(100, 120), reread: (options) => (calls.push(options), now) }, handlers(), view());
    scroll();
    runFrames();
    fire(win as unknown as EventTarget, 'resize');
    runFrames();
    expect(calls).toEqual([undefined, { force: true }]);
  });

  it('M4: no re-place while the corner is being dragged; the latest follow is applied once the gesture ends', () => {
    const handle = () => container.querySelector('.popup-resize') as HTMLElement;
    popup.open(source(at(100, 120)), handlers(), view());
    pointer(handle(), 'pointerdown', 428, 300);
    pointer(handle(), 'pointermove', 400, 280); // a resize in progress
    const during = popupEl().getAttribute('style');
    now = at(60, 80);
    scroll();
    runFrames();
    expect(popupEl().getAttribute('style')).toBe(during);
    expect(reads).toBe(0);
    now = at(40, 60);
    scroll();
    runFrames();
    expect(reads).toBe(0);
    pointer(handle(), 'pointerup', 400, 280);
    runFrames();
    expect(reads).toBe(1);
    expect(position()).toEqual({ left: '50px', top: '66px', bottom: '' });
    expect(closed).toBe(0);
  });

  it('M4: the same for a press on the header (a drag or a click about to be one)', () => {
    popup.open(source(at(100, 120)), handlers(), view());
    pointer(header(), 'pointerdown', 100, 140);
    now = at(60, 80);
    scroll();
    runFrames();
    expect(position()).toEqual({ left: '50px', top: '126px', bottom: '' });
    pointer(header(), 'pointerup', 100, 140);
    runFrames();
    expect(position()).toEqual({ left: '50px', top: '86px', bottom: '' });
  });

  it('a docked popup stays docked when its chrome grows (the box opening)', () => {
    popup.open(source(at(100, 120)), handlers(), view());
    popup.appendChunk('EXPL');
    popup.markDone();
    popup.setComposer(THREAD.idle());
    askButton().click();
    typeDraft();
    now = at(-60, -40);
    scroll();
    runFrames();
    expect(popupEl().style.maxHeight).toBe('480px');
    // The footer grows past what the dock left the thread: placed again, still docked, taller.
    const footerEl = container.querySelector('.popup-footer') as HTMLElement;
    Object.defineProperty(footerEl, 'offsetHeight', { configurable: true, get: () => 500 });
    undo.push(() => delete (footerEl as unknown as Record<string, unknown>).offsetHeight);
    popup.setFooter({ short: 'a', full: 'a · b' });
    infoButton().click();
    expect(popupEl().getAttribute('data-placement')).toBe('docked');
    expect(position()).toEqual({ left: '50px', top: '8px', bottom: '' });
    // The chrome now (borders 2; the footer with the full text open counted as 500 - 8 + 8 + one 19 px
    // line = 519) + MIN_THREAD_HEIGHT 80: the footer is never clipped.
    expect(popupEl().style.maxHeight).toBe('601px');
  });

  it('a moved popup stays put on a scroll, on or off screen, and is never re-read for it', () => {
    popup.open(source(at(100, 120)), handlers(), view());
    drag(header(), 100, 140, 200, 100);
    expect(popup.isMoved()).toBe(true);
    const put = position();
    for (const next of [at(50, 70), at(-60, -40), null, at(900, 920)]) {
      now = next;
      scroll();
      runFrames();
      expect(position()).toEqual(put);
    }
    expect(reads).toBe(0);
    expect(closed).toBe(0);
  });

  it('a snap back with the highlight off screen docks (never closes), and the popup stays kept', () => {
    popup.open(source(at(100, 120)), handlers(), view());
    drag(header(), 100, 140, 200, 100);
    now = at(-60, -40);
    scroll();
    runFrames();
    fire(header(), 'dblclick');
    expect(popup.isMoved()).toBe(false);
    expect(popup.isOpen()).toBe(true);
    expect(popupEl().getAttribute('data-placement')).toBe('docked');
    // Scrolling back towards it never closes it, nor does an outside click (kept once moved).
    now = at(-30, -10);
    scroll();
    runFrames();
    fire(doc.body, 'pointerdown');
    expect(closed).toBe(0);
    now = at(200, 220);
    scroll();
    runFrames();
    expect(position()).toEqual({ left: '50px', top: '226px', bottom: '' });
  });

  it('the sheet stays docked on a scroll, even off screen', () => {
    clientSize(400, 700);
    popup.open(source(at(100, 120)), handlers(), view());
    expect(popupEl().getAttribute('data-placement')).toBe('sheet');
    const before = position();
    for (const next of [at(300, 320), at(-60, -40), null]) {
      now = next;
      scroll();
      runFrames();
      expect(position()).toEqual(before);
    }
    expect(closed).toBe(0);
  });

  it('V12-F6: a scroll inside our own popup (the thread) is ignored', () => {
    popup.open(source(at(100, 120)), handlers(), view());
    now = at(-60, -40);
    scroll(thread());
    expect(frames).toHaveLength(0);
    expect(closed).toBe(0);
  });

  it('Task 8 open item: a window resize with the highlight off screen docks a kept popup, never places it by the off-screen highlight', () => {
    popup.open(source(at(100, 120)), handlers(), view());
    popup.appendChunk('EXPL');
    popup.markDone();
    popup.setComposer(THREAD.idle());
    askButton().click();
    typeDraft();
    now = at(700, 720);
    clientSize(1200, 600);
    fire(win as unknown as EventTarget, 'resize');
    runFrames();
    expect(popupEl().getAttribute('data-placement')).toBe('docked');
    expect(position()).toEqual({ left: '50px', top: '', bottom: '8px' });
    // A resize with it on screen: the D1 rules choose afresh (no side kept).
    now = at(200, 220);
    fire(win as unknown as EventTarget, 'resize');
    runFrames();
    expect(popupEl().getAttribute('data-placement')).toBe('below');
  });

  it('a resize and a scroll in one frame: one placement, the resize\'s (the D1 rules afresh)', () => {
    popup.open(source(at(740, 760)), handlers(), view());
    now = at(400, 420);
    scroll();
    fire(win as unknown as EventTarget, 'resize');
    expect(frames).toHaveLength(1);
    runFrames();
    expect(popupEl().getAttribute('data-placement')).toBe('below');
    expect(reads).toBe(1);
  });
});

// ---- v12 Task 14: v10 leftovers M1 (IME Escape), M8 (keys on the popup's buttons), T6-1 ------------

describe('popup — keys (v12 Task 14)', () => {
  const simplifyButton = () => container.querySelector('.popup-simpler') as HTMLElement;
  const closeX = () => container.querySelector('.popup-close') as HTMLElement;
  const gripEl = () => container.querySelector('.popup-grip') as HTMLElement;
  const cornerEl = () => container.querySelector('.popup-resize') as HTMLElement;

  /** The page's listeners on `type`, for the keys of one test. */
  function onPage(type: 'keydown' | 'keyup', act: () => void): string[] {
    const heard: string[] = [];
    const listener = (event: Event) => void heard.push((event as KeyboardEvent).key);
    doc.addEventListener(type, listener);
    try {
      act();
    } finally {
      doc.removeEventListener(type, listener);
    }
    return heard;
  }

  it('Escape during IME composition does not close the popup or the box', () => {
    explained(); // box open, empty, nothing sent: a plain Escape would close the box
    fire(input(), 'keydown', { key: 'Escape', isComposing: true });
    expect(footerMode()).toBe('box');
    fire(input(), 'keydown', { key: 'Escape', keyCode: 229 });
    expect(footerMode()).toBe('box');
    expect(closed).toBe(0);
    // With a draft, and on the Send arrow, and on a header button, and on the page.
    type('why?');
    fire(input(), 'keydown', { key: 'Escape', isComposing: true });
    fire(send(), 'keydown', { key: 'Escape', isComposing: true });
    fire(simplifyButton(), 'keydown', { key: 'Escape', isComposing: true });
    fire(doc.body, 'keydown', { key: 'Escape', isComposing: true });
    expect(closed).toBe(0);
    expect(popupEl().classList.contains('visible')).toBe(true);
    expect(input().value).toBe('why?');
    // An empty box that was sent from (Escape would close the popup): composing still does not.
    popup.beginFollowUp('why?');
    popup.markDone();
    popup.setComposer(THREAD.idle());
    fire(input(), 'keydown', { key: 'Escape', isComposing: true });
    expect(closed).toBe(0);
  });

  it('Space and Enter on Simplify, Send, ×, Ask a follow-up, the grip and the corner do not reach the page', () => {
    explained(undefined, false);
    type('');
    for (const type of ['keydown', 'keyup'] as const) {
      const heard = onPage(type, () => {
        for (const key of [' ', 'Enter']) {
          for (const el of [simplifyButton(), send(), closeX(), askButton(), gripEl(), cornerEl()]) fire(el, type, { key });
        }
      });
      expect(heard).toEqual([]);
    }
    expect(popupEl().classList.contains('visible')).toBe(true); // a bare key event activates nothing here
  });

  it('keys outside the popup are still the page\'s', () => {
    explained(undefined, false);
    const heard = onPage('keydown', () => fire(doc.body, 'keydown', { key: 'Enter' }));
    expect(heard).toEqual(['Enter']);
  });

  it('a button still activates on its own click, and Enter in the box still sends, Shift+Enter does not', () => {
    explained(undefined, false);
    simplifyButton().click();
    askButton().click();
    type('why?');
    fire(input(), 'keydown', { key: 'Enter', shiftKey: true });
    expect(asked).toEqual([]);
    fire(input(), 'keydown', { key: 'Enter' });
    expect(asked).toEqual(['why?']);
  });

  it('keyup of Escape on the popup does not reach the page either', () => {
    explained(undefined, false);
    const heard = onPage('keyup', () => fire(simplifyButton(), 'keyup', { key: 'Escape' }));
    expect(heard).toEqual([]);
  });

  it('Escape on a popup button still closes the popup, and the page never sees it', () => {
    explained(undefined, false);
    const heard = onPage('keydown', () => fire(simplifyButton(), 'keydown', { key: 'Escape' }));
    expect(closed).toBe(1);
    expect(heard).toEqual([]);
  });

  it('Escape on Ask a follow-up, the grip and × closes the popup', () => {
    for (const el of [askButton, gripEl, closeX]) {
      explained(undefined, false);
      fire(el(), 'keydown', { key: 'Escape' });
      expect(popupEl().classList.contains('visible')).toBe(false);
    }
  });

  it('Escape in an empty never-sent box closes only the box; with text it stays', () => {
    explained();
    fire(input(), 'keydown', { key: 'Escape' });
    expect(closed).toBe(0);
    expect(footerMode()).toBe('button');
    askButton().click();
    type('draft');
    fire(input(), 'keydown', { key: 'Escape' });
    expect(footerMode()).toBe('box');
    expect(closed).toBe(0);
  });

  it('a kept popup ignores a page Escape but an Escape on its button still closes it', () => {
    explained();
    type('draft'); // typed: kept
    const pageBox = doc.createElement('input');
    doc.body.append(pageBox as never);
    fire(pageBox, 'keydown', { key: 'Escape' });
    fire(doc.body, 'keydown', { key: 'Escape', defaultPrevented: true });
    expect(closed).toBe(0);
    fire(simplifyButton(), 'keydown', { key: 'Escape' });
    expect(closed).toBe(1);
    pageBox.remove();
  });

  it('T6-1: after a click on Send the box has focus (the arrow just went disabled)', () => {
    explained();
    type('why?');
    const calls = focusCalls(() => {
      send().click();
      popup.beginFollowUp('why?'); // what onAsk's caller does
    });
    expect(asked).toEqual(['why?']);
    expect(calls).toContain('popup-input');
    expect(calls[calls.length - 1]).toBe('popup-input');
    expect(footerMode()).toBe('box'); // the box stays open after a send
  });
});

// ---- v12 Task 13 fix round 2 (Batch C item 5): Enter on Simplify must not drop focus to <body> -------
// A focused button that becomes `disabled` (or hidden) loses focus in the browser. Simplify now uses
// aria-disabled and ignores presses while it is not available; at the simplest level, where it can
// no longer act, focus goes into the thread. This models the browser: activeElement reads as <body>
// for a focused element that is disabled or hidden.
describe('Simplify keeps the keyboard user\'s place (Batch C item 5)', () => {
  let active: Element | null = null;
  const protoOf = () => (win.HTMLElement as { prototype: Record<string, unknown> }).prototype;
  let realFocus: unknown;
  const focused = (): Element | null => {
    const el = active as (HTMLElement & { disabled?: boolean }) | null;
    if (!el || !el.isConnected || el.disabled || el.hidden) return doc.body;
    return el;
  };
  beforeEach(() => {
    active = null;
    realFocus = protoOf().focus;
    protoOf().focus = function (this: Element) {
      active = this;
    };
    Object.defineProperty(doc, 'activeElement', { configurable: true, get: focused });
  });
  afterEach(() => {
    protoOf().focus = realFocus;
    delete (doc as unknown as Record<string, unknown>).activeElement;
  });
  let presses = 0;
  const openIt = () => {
    presses = 0;
    popup.open(AT, handlers({ onSimpler: () => void presses++ }), view());
    popup.appendChunk('The original explanation.');
    popup.markDone();
    popup.setComposer(THREAD.idle());
  };
  const simplify = () => container.querySelector('.popup-simpler') as HTMLButtonElement;
  const states = {
    ready: { visible: true, enabled: true, label: 'Simplify', title: '' },
    busy: { visible: true, enabled: false, label: 'Simplifying…', title: '', busy: true },
    simplest: { visible: true, enabled: false, label: 'Simplify', title: 'This is already the simplest version' },
    gone: { visible: false, enabled: false, label: 'Simplify', title: '' },
  };

  it('Enter on Simplify: focus stays on it while the rewrite runs and after it ends', () => {
    openIt();
    popup.setSimplerButton(states.ready);
    simplify().focus();
    simplify().click(); // what Enter does on a button
    popup.setSimplerButton(states.busy);
    expect(focused()).toBe(simplify());
    popup.setSimplerButton(states.ready);
    expect(focused()).toBe(simplify());
  });

  it('presses are ignored while it is not available', () => {
    openIt();
    popup.setSimplerButton(states.busy);
    simplify().click();
    expect(presses).toBe(0);
  });

  it('at the last level (or when it goes away) focus moves into the thread', () => {
    for (const last of [states.simplest, states.gone]) {
      openIt();
      popup.setSimplerButton(states.ready);
      simplify().focus();
      popup.setSimplerButton(states.busy);
      popup.setSimplerButton(last);
      const thread = container.querySelector('.popup-thread')!;
      expect(focused()).toBe(thread);
      expect(thread.getAttribute('tabindex')).toBe('-1');
    }
  });

  it('the thread keeps its Tab-reachable state: no tabindex when fresh, and none again after focus left it', () => {
    openIt();
    const thread = container.querySelector('.popup-thread')!;
    expect(thread.hasAttribute('tabindex')).toBe(false);
    popup.setSimplerButton(states.ready);
    simplify().focus();
    popup.setSimplerButton(states.simplest);
    expect(thread.getAttribute('tabindex')).toBe('-1'); // only while it is being focused
    fire(thread, 'blur');
    expect(thread.hasAttribute('tabindex')).toBe(false);
  });

  it('a button labelled differently is still "busy" by its flag, not its words', () => {
    openIt();
    popup.setSimplerButton(states.ready);
    simplify().focus();
    popup.setSimplerButton({ ...states.busy, label: 'Working…' });
    expect(focused()).toBe(simplify());
  });

  it('a mouse click does not newly take focus anywhere', () => {
    openIt();
    popup.setSimplerButton(states.ready);
    const calls = focusCalls(() => simplify().click());
    expect(calls).toEqual([]);
  });
});
