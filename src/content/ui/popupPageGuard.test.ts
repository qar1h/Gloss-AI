// Task 16b: ChatGPT's early page-world key guard (content/pageKeyGuard.ts) with the real popup code.
//
// Live (V12-U7b, 2026-12-23): "a" on Simplify or the header typed "a" into ChatGPT's composer. A ChatGPT
// window capture keydown listener, registered before our content script, moved focus to its composer
// and inserted the character before any listener of ours ran. The guard is installed at document_start
// in the page world, so here it is registered first, then the page's own listeners (one on window in the
// capture phase, as ChatGPT's), then the popup (our content script, document_idle). The dispatch has real
// phases (phasedEvents.testkit.ts); the host is an element with the popup's real tag and a plain container
// inside it stands in for WXT's shadow root (no retargeting, so a composed path shows the real target, as
// an open shadow root does in the page world). Task 16c: the Explain button too, under its own real tag
// (live check V12-U7c: "a" on it was typed into ChatGPT's composer).

import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { parseHTML } from 'linkedom';
import type { PopupHandle } from './popup';
import type { ExplainButtonHandle } from './explainButton';
import { initialThreadState, threadReduce } from '../threadState';
import { BUTTON_HOST_TAG, GUARD_HANDBACK_EVENT, POPUP_HOST_TAG, installPageKeyGuard } from '../pageKeyGuard';
import { installPhasedDispatch } from './phasedEvents.testkit';

installPhasedDispatch();

let popup: PopupHandle;
let button: ExplainButtonHandle;
let buttonHost: HTMLElement;
let buttonContainer: HTMLElement;
let host: HTMLElement;
let container: HTMLElement;
let doc: Document;
let win: Record<string, unknown>;

/** What the page's keydown/keyup listeners saw: "<type> <key> <place> <phase>". */
let seen: string[] = [];
const pageListener = (where: string) => (event: Event) => {
  const phase = event.eventPhase === 1 ? 'capture' : event.eventPhase === 2 ? 'target' : 'bubble';
  seen.push(`${event.type} ${(event as Event & { key?: string }).key} ${where} ${phase}`);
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

  // document_start, page world: before anything of the page.
  installPageKeyGuard(window as unknown as Window & typeof globalThis);

  // ChatGPT's own listeners: a window capture keydown one (the one that steals the character), document
  // capture, and bubble ones. keyup only on document capture and window bubble: a page keyup listener on
  // window capture registered before our content script sees a "/" keyup today, as before 16b, and it
  // types nothing (V12-U7a passed on ChatGPT).
  const w = window as unknown as Window;
  w.addEventListener('keydown', pageListener('window'), true);
  doc.addEventListener('keydown', pageListener('document'), true);
  doc.addEventListener('keydown', pageListener('document'));
  w.addEventListener('keydown', pageListener('window'));
  doc.addEventListener('keyup', pageListener('document'), true);
  w.addEventListener('keyup', pageListener('window'));

  // document_idle, our content script: the popup, under a host with its real tag.
  host = document.createElement(POPUP_HOST_TAG) as unknown as HTMLElement;
  container = document.createElement('div') as unknown as HTMLElement;
  host.append(container);
  document.body.append(host as never);
  // Task 16c: the Explain button too, under a host with its real tag.
  buttonHost = document.createElement(BUTTON_HOST_TAG) as unknown as HTMLElement;
  buttonContainer = document.createElement('div') as unknown as HTMLElement;
  buttonHost.append(buttonContainer);
  document.body.append(buttonHost as never);
  g.createShadowRootUi = async (_ctx: unknown, options: { name: string; onMount: (c: HTMLElement, s: { host: HTMLElement }) => void }) => ({
    mount: () =>
      options.name === BUTTON_HOST_TAG ? options.onMount(buttonContainer, { host: buttonHost }) : options.onMount(container, { host }),
  });
  g.MutationObserver = class {
    observe(): void {}
    disconnect(): void {}
  };
  Object.assign(window, { requestAnimationFrame: () => 0, cancelAnimationFrame: () => undefined });
  const { createPopup } = await import('./popup');
  const { createExplainButton } = await import('./explainButton');
  popup = await createPopup({} as never);
  button = await createExplainButton({} as never, () => undefined, {});
});

/** A stand-in for the selection's Range (as in explainButton.test.ts): on screen, not collapsed. */
const at = { top: 100, bottom: 120, left: 100, right: 300 };
function buttonUp(): void {
  const r = {
    collapsed: false,
    startContainer: { isConnected: true },
    getBoundingClientRect: () => ({ ...at, width: at.right - at.left, height: at.bottom - at.top }),
    getClientRects: () => [r.getBoundingClientRect()],
    cloneRange: () => r,
  };
  button.show({ range: r as unknown as Range, rect: { ...at } }, 'light');
}
const explain = () => buttonContainer.querySelector('.explain-button') as HTMLButtonElement;
const buttonShown = () => explain().classList.contains('visible');

const askButton = () => container.querySelector('.popup-ask') as HTMLButtonElement;
const composer = () => container.querySelector('.popup-composer') as HTMLElement;
const input = () => container.querySelector('.popup-input') as HTMLTextAreaElement;
const popupEl = () => container.querySelector('.popup') as HTMLElement;
const simplify = () => container.querySelector('.popup-simpler') as HTMLElement;
const grip = () => container.querySelector('.popup-grip') as HTMLElement;
const info = () => container.querySelector('.popup-info') as HTMLElement;
const closeButton = () => container.querySelector('.popup-close') as HTMLElement;

function key(target: EventTarget, type: 'keydown' | 'keyup', k: string, props: Record<string, unknown> = {}): Event {
  const event = new (win.Event as unknown as typeof Event)(type, { bubbles: true, cancelable: true });
  Object.assign(event, { key: k, ctrlKey: false, metaKey: false, altKey: false, isComposing: false, keyCode: 0 }, props);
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

/** How many times the popup moved focus into its box (once per "/" handled). */
let boxFocuses = 0;
let counting = false;
function countBoxFocus(): void {
  boxFocuses = 0;
  if (counting) return; // wrapped once: a second wrapper would count each focus twice
  counting = true;
  const box = input();
  const original = box.focus?.bind(box);
  box.focus = ((options?: FocusOptions) => {
    boxFocuses += 1;
    original?.(options);
  }) as typeof box.focus;
}

beforeEach(() => {
  popup.close();
  button.hide();
  seen = [];
});

describe('the guard: a typing key on a popup control never reaches the page', () => {
  it('"a", "Z", "7" and "?" on Simplify, the grip, the popup root, the Ask button, ⓘ and ×: prevented, and no page listener sees them', () => {
    explained();
    for (const target of [simplify(), grip(), popupEl(), askButton(), info(), closeButton()]) {
      for (const k of ['a', 'Z', '7', '?']) {
        const down = key(target, 'keydown', k);
        expect(down.defaultPrevented, `${k} on ${target.className}`).toBe(true);
      }
    }
    expect(seen).toEqual([]);
    expect(composer().hidden).toBe(true); // a letter is no shortcut of ours: nothing opened
  });

  it('a typing key from the page is untouched: the page sees it in every phase and nothing is prevented', () => {
    explained();
    const pageBox = doc.createElement('textarea');
    doc.body.append(pageBox);
    const down = key(pageBox, 'keydown', 'a');
    const slash = key(pageBox, 'keydown', '/');
    pageBox.remove();
    expect(down.defaultPrevented || slash.defaultPrevented).toBe(false);
    expect(composer().hidden).toBe(true);
    expect(seen).toEqual([
      'keydown a window capture', 'keydown a document capture', 'keydown a document bubble', 'keydown a window bubble',
      'keydown / window capture', 'keydown / document capture', 'keydown / document bubble', 'keydown / window bubble',
    ]);
  });

  it('a typing key in our own box is untouched by the guard: not prevented, the page capture listener sees it as before, the box stops it on its way up (v10)', () => {
    explained();
    askButton().click();
    const down = key(input(), 'keydown', 'a');
    const slash = key(input(), 'keydown', '/');
    expect(down.defaultPrevented || slash.defaultPrevented).toBe(false);
    expect(seen).toEqual(['keydown a window capture', 'keydown a document capture', 'keydown / window capture', 'keydown / document capture']);
  });

  it('a shortcut (Ctrl+A) and a key during IME composition on a popup control are not taken', () => {
    explained();
    const ctrl = key(simplify(), 'keydown', 'a', { ctrlKey: true });
    const ime = key(simplify(), 'keydown', 'a', { isComposing: true });
    expect(ctrl.defaultPrevented || ime.defaultPrevented).toBe(false);
    expect(seen.filter((line) => line.endsWith('window capture'))).toHaveLength(2);
  });
});

describe('the guard leaves every key the popup uses for activation, navigation, the grip or close', () => {
  it('Escape on Simplify still closes the popup (our root handler ran)', () => {
    explained();
    key(simplify(), 'keydown', 'Escape');
    expect(popupEl().classList.contains('visible')).toBe(false);
    expect(seen).toContain('keydown Escape window capture'); // the guard did not take it
  });

  it('Enter and Space on the Ask button still open the box (its own handler ran)', () => {
    for (const k of ['Enter', ' ']) {
      popup.close();
      explained();
      const down = key(askButton(), 'keydown', k);
      expect(composer().hidden, JSON.stringify(k)).toBe(false);
      expect(down.defaultPrevented).toBe(true); // the Ask handler's own preventDefault
    }
  });

  it('an arrow on the grip is still the grip\'s (it prevents the page scroll itself); Tab reaches the page as before', () => {
    explained();
    for (const k of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
      expect(key(grip(), 'keydown', k).defaultPrevented, k).toBe(true);
    }
    const tab = key(grip(), 'keydown', 'Tab');
    expect(tab.defaultPrevented).toBe(false);
    expect(seen).toContain('keydown Tab window capture');
  });
});

describe('the hand-back: "/" taken by the guard still runs our "/" behaviour, exactly once', () => {
  it('"/" on Simplify opens the box once, is prevented, and no page listener sees the keydown; its keyup in the box is ours too', () => {
    explained();
    countBoxFocus();
    const down = key(simplify(), 'keydown', '/');
    expect(down.defaultPrevented).toBe(true);
    expect(composer().hidden).toBe(false);
    expect(askButton().hidden).toBe(true);
    expect(boxFocuses).toBe(1); // handled once: a second run would focus the box again
    key(input(), 'keyup', '/'); // the latch (16a) was set by the hand-back
    expect(seen).toEqual([]);
  });

  it('"/" on the grip with the box already open moves into it once, unseen by the page', () => {
    explained();
    askButton().click();
    countBoxFocus();
    const down = key(grip(), 'keydown', '/');
    expect(down.defaultPrevented).toBe(true);
    expect(boxFocuses).toBe(1);
    expect(seen).toEqual([]);
  });

  it('a taken typing key resets the "/" latch, as any keydown does (16a review Minor 1): a later stray "/" keyup reaches the page', () => {
    explained();
    key(simplify(), 'keydown', '/'); // taken; suppose its keyup goes elsewhere
    key(simplify(), 'keydown', 'a'); // taken by the guard, handed back
    seen = [];
    key(popupEl(), 'keyup', '/');
    expect(seen).toContain('keyup / document capture');
  });

  it('a hand-back event while the popup is closed does nothing (the page can dispatch it too)', () => {
    explained();
    popup.close();
    host.dispatchEvent(new (win.CustomEvent as unknown as typeof CustomEvent)(GUARD_HANDBACK_EVENT, { detail: '/' }));
    expect(composer().hidden).toBe(true);
  });

  it('a hand-back event with a non-string detail is ignored', () => {
    explained();
    host.dispatchEvent(new (win.CustomEvent as unknown as typeof CustomEvent)(GUARD_HANDBACK_EVENT, { detail: { key: '/' } }));
    expect(composer().hidden).toBe(true);
  });
});

describe('the guard on the Explain button host (Task 16c, live check V12-U7c)', () => {
  it('"a", "Z", "7", "?" and "/" on the Explain button: prevented, no page listener sees them (ChatGPT\'s window capture one included), and the button stays shown', () => {
    buttonUp();
    expect(buttonShown()).toBe(true);
    for (const k of ['a', 'Z', '7', '?', '/']) expect(key(explain(), 'keydown', k).defaultPrevented, k).toBe(true);
    expect(seen).toEqual([]);
    expect(buttonShown()).toBe(true);
  });

  it('a "/" taken on the Explain button is handed back to nothing: an open popup\'s box stays closed', () => {
    explained();
    buttonUp();
    countBoxFocus();
    const handBacks: string[] = [];
    const record = (event: Event) => handBacks.push(String((event as CustomEvent).detail));
    host.addEventListener(GUARD_HANDBACK_EVENT, record);
    buttonHost.addEventListener(GUARD_HANDBACK_EVENT, record);
    key(explain(), 'keydown', '/');
    host.removeEventListener(GUARD_HANDBACK_EVENT, record);
    buttonHost.removeEventListener(GUARD_HANDBACK_EVENT, record);
    expect(handBacks).toEqual([]);
    expect(composer().hidden).toBe(true);
    expect(askButton().hidden).toBe(false);
    expect(boxFocuses).toBe(0);
  });

  it('its own keys are left alone: Enter, Space and Tab reach the page unprevented; Escape hides it and reaches the page', () => {
    buttonUp();
    for (const k of ['Enter', ' ', 'Tab']) expect(key(explain(), 'keydown', k).defaultPrevented, JSON.stringify(k)).toBe(false);
    expect(buttonShown()).toBe(true);
    const escape = key(explain(), 'keydown', 'Escape');
    expect(escape.defaultPrevented).toBe(false);
    expect(buttonShown()).toBe(false);
    expect(seen.filter((line) => line.endsWith('window capture'))).toEqual([
      'keydown Enter window capture', 'keydown   window capture', 'keydown Tab window capture', 'keydown Escape window capture',
    ]);
  });

  it('a key from the page with the button showing is untouched', () => {
    buttonUp();
    const pageBox = doc.createElement('textarea');
    doc.body.append(pageBox);
    const down = key(pageBox, 'keydown', 'a');
    pageBox.remove();
    expect(down.defaultPrevented).toBe(false);
    expect(seen).toEqual(['keydown a window capture', 'keydown a document capture', 'keydown a document bubble', 'keydown a window bubble']);
  });
});
