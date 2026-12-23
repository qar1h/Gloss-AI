// Task 16a fix 1: a "/" pressed with focus in the popup never reaches the page, in ANY phase.
//
// Live (Task 16, V12-U7): on ChatGPT, "/" on a popup control opened our box AND typed "/" into ChatGPT's
// composer. The popup stopped the key on the popup element, in the bubble phase, which a page listener in
// the CAPTURE phase (on window or document) has already seen. linkedom has no capture phase (its dispatch
// calls every listener on the way up), so this file swaps in a dispatch with the DOM's three phases
// (capture from window down, the target, bubble back up), stopPropagation and stopImmediatePropagation,
// before anything is created. What it still cannot model: shadow DOM (WXT's shadow root is stubbed with a
// plain container, so there is no retargeting: a window listener sees the real target, not the host) and
// the browser's default actions (no keypress or text input follows a keydown, prevented or not).

import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { parseHTML } from 'linkedom';
import type { PopupHandle } from './popup';
import { initialThreadState, threadReduce } from '../threadState';
import { installPhasedDispatch } from './phasedEvents.testkit';

// Patched before parseHTML (phasedEvents.testkit.ts).
installPhasedDispatch();

let popup: PopupHandle;
let container: HTMLElement;
let doc: Document;
let win: Record<string, unknown>;

/** What a page listener saw, per place and phase, e.g. "window capture". */
let seen: string[] = [];
const pageListener = (where: string) => (event: Event) => {
  if ((event as Event & { key?: string }).key === '/') seen.push(`${where} ${event.eventPhase === 1 ? 'capture' : event.eventPhase === 2 ? 'target' : 'bubble'}`);
};

/** What a page keypress listener saw (any key): "<key> <place> <phase>". */
let pressed: string[] = [];
const pressListener = (where: string) => (event: Event) => {
  pressed.push(`${(event as Event & { key?: string }).key} ${where} ${event.eventPhase === 1 ? 'capture' : event.eventPhase === 2 ? 'target' : 'bubble'}`);
};

beforeAll(async () => {
  const { window, document } = parseHTML('<!doctype html><html><body></body></html>');
  win = window as unknown as Record<string, unknown>;
  win.innerWidth = 1200;
  win.innerHeight = 800;
  doc = document as unknown as Document;
  const g = globalThis as unknown as Record<string, unknown>;
  g.window = window;
  g.document = document;

  // The page's own listeners, registered before the content script runs (ChatGPT has keydown capture
  // listeners on window and on document, and bubble ones further down).
  doc.addEventListener('keydown', pageListener('document'), true);
  doc.addEventListener('keydown', pageListener('document'));
  doc.body.addEventListener('keydown', pageListener('body'), true);
  doc.body.addEventListener('keydown', pageListener('body'));
  (win as unknown as Window).addEventListener('keydown', pageListener('window'));
  doc.addEventListener('keyup', pageListener('document'), true);
  (win as unknown as Window).addEventListener('keyup', pageListener('window'));
  // ChatGPT's "type to focus the composer" listener is a window keypress one (bubble), seen in the probe.
  (win as unknown as Window).addEventListener('keypress', pressListener('window'));
  doc.addEventListener('keypress', pressListener('document'), true);

  container = document.createElement('div') as unknown as HTMLElement;
  document.body.append(container as never);
  g.createShadowRootUi = async (_ctx: unknown, options: { onMount: (c: HTMLElement, s: { host: HTMLElement }) => void }) => ({
    mount: () => options.onMount(container, { host: container }),
  });
  const { createPopup } = await import('./popup');
  popup = await createPopup({} as never);

  // A window capture listener the page adds after the content script started (before the popup opens).
  (win as unknown as Window).addEventListener('keydown', pageListener('window'), true);
  (win as unknown as Window).addEventListener('keyup', pageListener('window'), true);
  (win as unknown as Window).addEventListener('keypress', pressListener('window'), true);
});

const askButton = () => container.querySelector('.popup-ask') as HTMLButtonElement;
const composer = () => container.querySelector('.popup-composer') as HTMLElement;
const input = () => container.querySelector('.popup-input') as HTMLTextAreaElement;
const popupEl = () => container.querySelector('.popup') as HTMLElement;
const simplify = () => container.querySelector('.popup-simpler') as HTMLElement;

function key(target: EventTarget, type: 'keydown' | 'keyup' | 'keypress', props: Record<string, unknown> = {}): Event {
  const event = new (win.Event as unknown as typeof Event)(type, { bubbles: true, cancelable: true });
  Object.assign(event, { key: '/' }, props);
  target.dispatchEvent(event);
  return event;
}

function explained(): void {
  popup.open({ anchor: { rect: { top: 10, bottom: 20, left: 10, right: 50 }, lastLine: { top: 10, bottom: 20, left: 10, right: 50 }, message: null } } as never, {
    onClose: () => undefined,
    onSimpler: () => undefined,
    onAsk: () => undefined,
  }, { theme: 'light', quote: 'q' });
  popup.appendChunk('An explanation.');
  popup.markDone();
  popup.setComposer(threadReduce(initialThreadState(), { type: 'done', request: 0, text: 'x' }).state);
}

beforeEach(() => {
  popup.close();
  seen = [];
  pressed = [];
});

describe('popup — "/" is never seen by the page when focus is in the popup (Task 16a fix 1)', () => {
  it('the dispatch in this file has real phases: a page capture listener runs before a bubble one', () => {
    const pageBox = doc.createElement('div');
    doc.body.append(pageBox);
    key(pageBox, 'keydown');
    pageBox.remove();
    expect(seen).toEqual(['window capture', 'document capture', 'body capture', 'body bubble', 'document bubble', 'window bubble']);
  });

  it('on a popup control, "/" opens the box and no page listener sees the keydown or its keyup, in any phase', () => {
    explained();
    const down = key(simplify(), 'keydown');
    expect(composer().hidden).toBe(false);
    expect(askButton().hidden).toBe(true);
    expect(down.defaultPrevented).toBe(true); // nothing is typed (into the page or anywhere else)
    // The keyup lands where focus now is (the box): still ours.
    key(input(), 'keyup');
    expect(seen).toEqual([]);
  });

  it('with the box open, "/" on another popup control moves into it, unseen by the page', () => {
    explained();
    askButton().click();
    const down = key(popupEl(), 'keydown');
    expect(down.defaultPrevented).toBe(true);
    expect(seen).toEqual([]);
  });

  it('while the answer is loading (nothing to open), "/" in the popup is still kept from the page', () => {
    popup.open({ anchor: { rect: { top: 10, bottom: 20, left: 10, right: 50 }, lastLine: { top: 10, bottom: 20, left: 10, right: 50 }, message: null } } as never, {
      onClose: () => undefined,
      onAsk: () => undefined,
    }, { theme: 'light', quote: 'q' });
    popup.setComposer(initialThreadState());
    const down = key(popupEl(), 'keydown');
    expect(composer().hidden).toBe(true);
    expect(down.defaultPrevented).toBe(true);
    expect(seen).toEqual([]);
  });

  it('with focus on the page, the page sees "/" in every phase as before, and the popup does nothing', () => {
    explained();
    const pageBox = doc.createElement('textarea');
    doc.body.append(pageBox);
    const down = key(pageBox, 'keydown');
    const up = key(pageBox, 'keyup');
    pageBox.remove();
    expect(down.defaultPrevented || up.defaultPrevented).toBe(false);
    expect(composer().hidden).toBe(true);
    expect(seen).toEqual([
      // keydown
      'window capture', 'document capture', 'body capture', 'body bubble', 'document bubble', 'window bubble',
      // keyup (the page listens for it on window and document only)
      'window capture', 'document capture', 'window bubble',
    ]);
  });

  it('in our own text box "/" is a character: not taken, so it is typed there (unchanged since v10)', () => {
    explained();
    askButton().click();
    const down = key(input(), 'keydown');
    expect(down.defaultPrevented).toBe(false);
    // Unchanged on purpose: the box stops it on its way up, as in v10 (T4 passed on ChatGPT).
    expect(seen.filter((line) => line.endsWith('bubble'))).toEqual([]);
  });

  it('a "/" with a modifier is not ours, and a keyup with no "/" taken before it is left alone', () => {
    explained();
    key(simplify(), 'keydown', { ctrlKey: true });
    expect(composer().hidden).toBe(true);
    expect(seen).toContain('window capture');
    seen = [];
    key(popupEl(), 'keyup');
    expect(seen).toContain('window capture');
  });
});

describe('popup — fix round 1: a stale "/" latch, and character keys on popup controls', () => {
  it('a "/" keydown taken without its keyup coming back, then any other keydown: a later "/" keyup in the popup reaches the page (review Minor 1)', () => {
    explained();
    key(simplify(), 'keydown'); // taken; its keyup goes elsewhere (focus left, a window switch)
    expect(composer().hidden).toBe(false);
    const pageBox = doc.createElement('textarea');
    doc.body.append(pageBox);
    key(pageBox, 'keydown', { key: 'a' }); // the next key, on the page: not ours
    pageBox.remove();
    seen = [];
    key(popupEl(), 'keyup'); // a "/" keyup with no "/" keydown taken just before it
    expect(seen).toContain('window capture');
    expect(seen).toContain('document capture');
  });

  it('the same after another keydown INSIDE the popup (an arrow on Simplify): the latch is reset', () => {
    explained();
    key(simplify(), 'keydown');
    key(simplify(), 'keydown', { key: 'ArrowDown' });
    seen = [];
    key(popupEl(), 'keyup');
    expect(seen).toContain('window capture');
  });

  it('a character key on a popup control: no page keypress listener sees it, in any phase, and nothing is prevented (review Minor 2)', () => {
    explained();
    for (const target of [simplify(), popupEl(), askButton()]) {
      for (const k of ['a', 'Z', '7', ' ', 'Enter']) {
        const press = key(target, 'keypress', { key: k });
        expect(press.defaultPrevented, `${k} on ${target.className}`).toBe(false); // a button's own Enter and Space still work
      }
    }
    expect(pressed).toEqual([]);
  });

  it('with focus on the page, the page still sees a character keypress in every phase', () => {
    explained();
    const pageBox = doc.createElement('textarea');
    doc.body.append(pageBox);
    const press = key(pageBox, 'keypress', { key: 'a' });
    pageBox.remove();
    expect(press.defaultPrevented).toBe(false);
    expect(pressed).toEqual(['a window capture', 'a document capture', 'a window bubble']);
  });

  it('typing in our own box still works: its keypress is not prevented, its input still updates the popup, and the box stops it on its way up as in v10', () => {
    explained();
    askButton().click();
    const press = key(input(), 'keypress', { key: 'a' });
    expect(press.defaultPrevented).toBe(false);
    // v10's isolation, unchanged: the box stops it at the box, so no bubble-phase page listener sees it.
    expect(pressed.filter((line) => line.endsWith('bubble'))).toEqual([]);
    const send = container.querySelector('.popup-send') as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    input().value = 'a';
    input().dispatchEvent(new (win.Event as unknown as typeof Event)('input', { bubbles: true }));
    expect(send.disabled).toBe(false); // the typed text reached our own handler
  });
});
