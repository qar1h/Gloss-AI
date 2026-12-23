// Task 16c: a typing key or "/" pressed with focus on one of our hosts (the popup, the Explain button), and
// not in our own text box, never reaches the page's keydown or keypress listeners: the content script's
// own guard, in the isolated world, on every site.
//
// Live (2026-12-24): on claude.ai, "a" on Simplify or the popup header was typed into claude.ai's composer
// (V12-U7b). The user's logging showed our handler did prevent it, but a claude.ai listener on the BUBBLE
// path between our host and document ignores defaultPrevented, focuses its composer and inserts the
// character. On ChatGPT, "a" on the Explain button was typed into ChatGPT's composer (V12-U7c; that one is
// ChatGPT's window capture listener, see popupPageGuard.test.ts). Our window capture listener runs before
// every document and bubble listener, so it stops the key there.
//
// Set-up: the page's listeners are registered BEFORE our content script (body, document, window bubble),
// then the popup and the Explain button, each under a host with its real tag and a plain container inside
// standing in for WXT's shadow root. A page window capture listener registered before us would still see
// the key (only ChatGPT has one that types, and the page-world guard covers it), so none is here. The
// dispatch has real phases (phasedEvents.testkit.ts); no default actions (no keypress follows a keydown).

import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { parseHTML } from 'linkedom';
import type { PopupHandle } from './popup';
import type { ExplainButtonHandle } from './explainButton';
import { initialThreadState, threadReduce } from '../threadState';
import { BUTTON_HOST_TAG, POPUP_HOST_TAG } from '../pageKeyGuard';
import { installPhasedDispatch } from './phasedEvents.testkit';

installPhasedDispatch();

let popup: PopupHandle;
let button: ExplainButtonHandle;
const hosts = new Map<string, { host: HTMLElement; container: HTMLElement }>();
let doc: Document;
let win: Record<string, unknown>;

/** What the page's key listeners saw: "<type> <key> <place> <phase>". */
let seen: string[] = [];
const pageListener = (where: string) => (event: Event) => {
  const phase = event.eventPhase === 1 ? 'capture' : event.eventPhase === 2 ? 'target' : 'bubble';
  seen.push(`${event.type} ${(event as Event & { key?: string }).key} ${where} ${phase}`);
};

/** A stand-in for the selection's Range (as in explainButton.test.ts): on screen, not collapsed. */
const at = { top: 100, bottom: 120, left: 100, right: 300 };
const fakeRange = (): Range => {
  const r = {
    collapsed: false,
    startContainer: { isConnected: true },
    getBoundingClientRect: () => ({ ...at, width: at.right - at.left, height: at.bottom - at.top }),
    getClientRects: () => [r.getBoundingClientRect()],
    cloneRange: () => r,
  };
  return r as unknown as Range;
};

class FakeMutationObserver {
  observe(): void {}
  disconnect(): void {}
}

beforeAll(async () => {
  const { window, document } = parseHTML('<!doctype html><html><body><div id="chat"><p>chat text</p></div></body></html>');
  win = window as unknown as Record<string, unknown>;
  doc = document as unknown as Document;
  const g = globalThis as unknown as Record<string, unknown>;
  g.window = window;
  g.document = document;
  g.MutationObserver = FakeMutationObserver;
  Object.assign(window, {
    innerWidth: 1200,
    innerHeight: 800,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => undefined,
  });

  // The page's own listeners, before our content script (claude.ai's composer one is on the bubble path).
  const w = window as unknown as Window;
  for (const type of ['keydown', 'keypress']) {
    doc.body.addEventListener(type, pageListener('body'), true);
    doc.body.addEventListener(type, pageListener('body'));
    doc.addEventListener(type, pageListener('document'), true);
    doc.addEventListener(type, pageListener('document'));
    w.addEventListener(type, pageListener('window'));
  }

  // Our content script: each UI under a host with its real tag.
  g.createShadowRootUi = async (_ctx: unknown, options: { name: string; onMount: (c: HTMLElement, s: { host: HTMLElement }) => void }) => {
    const host = document.createElement(options.name) as unknown as HTMLElement;
    const container = document.createElement('div') as unknown as HTMLElement;
    host.append(container);
    document.body.append(host as never);
    hosts.set(options.name, { host, container });
    return { mount: () => options.onMount(container, { host }) };
  };
  const { createPopup } = await import('./popup');
  const { createExplainButton } = await import('./explainButton');
  popup = await createPopup({} as never);
  button = await createExplainButton({} as never, () => undefined, {});
});

const inPopup = (selector: string) => hosts.get(POPUP_HOST_TAG)!.container.querySelector(selector) as HTMLElement;
const askButton = () => inPopup('.popup-ask') as HTMLButtonElement;
const composer = () => inPopup('.popup-composer');
const input = () => inPopup('.popup-input') as HTMLTextAreaElement;
const popupEl = () => inPopup('.popup');
const simplify = () => inPopup('.popup-simpler');
const grip = () => inPopup('.popup-grip');
const info = () => inPopup('.popup-info');
const closeButton = () => inPopup('.popup-close');
const explain = () => hosts.get(BUTTON_HOST_TAG)!.container.querySelector('.explain-button') as HTMLButtonElement;
const buttonShown = () => explain().classList.contains('visible');

function key(target: EventTarget, type: 'keydown' | 'keyup' | 'keypress', k: string, props: Record<string, unknown> = {}): Event {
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

function buttonUp(): void {
  button.show({ range: fakeRange(), rect: { ...at } }, 'light');
}

/** How many times the popup moved focus into its box (once per "/" handled). */
let boxFocuses = 0;
let counting = false;
function countBoxFocus(): void {
  boxFocuses = 0;
  if (counting) return;
  counting = true;
  const box = input();
  const original = box.focus?.bind(box);
  box.focus = ((options?: FocusOptions) => {
    boxFocuses += 1;
    original?.(options);
  }) as typeof box.focus;
}

const TYPING = ['a', 'Z', '7', '?', '/'];

beforeEach(() => {
  popup.close();
  button.hide();
  seen = [];
});

describe('the popup host: a typing key or "/" outside our box never reaches the page (claude.ai V12-U7b)', () => {
  it('on Simplify, the grip, the popup root, the Ask button, ⓘ and ×: prevented, and no page listener sees the keydown', () => {
    explained();
    for (const target of [simplify(), grip(), popupEl(), askButton(), info(), closeButton()]) {
      for (const k of TYPING) {
        // "/" opens the box (focus moves into it); close it again so every target is tried with the Ask button up.
        const down = key(target, 'keydown', k);
        expect(down.defaultPrevented, `${k} on ${target.className}`).toBe(true);
        if (k === '/') {
          popup.close();
          explained();
        }
      }
    }
    expect(seen).toEqual([]);
  });

  it('a letter is no shortcut of ours: nothing opens', () => {
    explained();
    key(simplify(), 'keydown', 'a');
    expect(composer().hidden).toBe(true);
    expect(popupEl().classList.contains('visible')).toBe(true);
  });

  it('"/" on Simplify opens the box exactly once, and on the grip with the box open moves into it once', () => {
    explained();
    countBoxFocus();
    key(simplify(), 'keydown', '/');
    expect(composer().hidden).toBe(false);
    expect(boxFocuses).toBe(1);
    countBoxFocus();
    key(grip(), 'keydown', '/');
    expect(boxFocuses).toBe(1);
    expect(seen).toEqual([]);
  });

  it('in our own box typing works: "a" and "/" are not prevented, and the box stops them on their way up (v10)', () => {
    explained();
    askButton().click();
    const down = key(input(), 'keydown', 'a');
    const slash = key(input(), 'keydown', '/');
    const press = key(input(), 'keypress', 'a');
    expect(down.defaultPrevented || slash.defaultPrevented || press.defaultPrevented).toBe(false);
    expect(seen.filter((line) => line.endsWith('bubble'))).toEqual([]);
    expect(seen).toContain('keydown a document capture'); // the capture phase, as before
  });

  it('from the page, every listener sees "a" and "/" and nothing is prevented', () => {
    explained();
    const pageBox = doc.createElement('textarea');
    doc.body.append(pageBox);
    const down = key(pageBox, 'keydown', 'a');
    const slash = key(pageBox, 'keydown', '/');
    pageBox.remove();
    expect(down.defaultPrevented || slash.defaultPrevented).toBe(false);
    expect(composer().hidden).toBe(true);
    for (const k of ['a', '/']) {
      expect(seen.filter((line) => line.startsWith(`keydown ${k} `))).toEqual([
        `keydown ${k} document capture`, `keydown ${k} body capture`, `keydown ${k} body bubble`, `keydown ${k} document bubble`, `keydown ${k} window bubble`,
      ]);
    }
  });

  it('a character keypress on a popup control is not seen by the page either (16a)', () => {
    explained();
    key(simplify(), 'keypress', 'a');
    expect(seen).toEqual([]);
  });

  it('shortcuts and IME keys are not taken (Ctrl+A, a key during composition)', () => {
    explained();
    const ctrl = key(simplify(), 'keydown', 'a', { ctrlKey: true });
    const ime = key(simplify(), 'keydown', 'a', { isComposing: true });
    expect(ctrl.defaultPrevented || ime.defaultPrevented).toBe(false);
    expect(seen).toContain('keydown a document capture');
  });
});

describe('the popup host: our own keys still work', () => {
  it('Escape on Simplify closes the popup, unseen by the page past the popup (root handler)', () => {
    explained();
    key(simplify(), 'keydown', 'Escape');
    expect(popupEl().classList.contains('visible')).toBe(false);
    // The page's capture listeners see it (it is not a typing key); the root stops it, so no bubble one does.
    expect(seen).toEqual(['keydown Escape document capture', 'keydown Escape body capture']);
  });

  it('Enter and Space on the Ask button open the box', () => {
    for (const k of ['Enter', ' ']) {
      popup.close();
      explained();
      key(askButton(), 'keydown', k);
      expect(composer().hidden, JSON.stringify(k)).toBe(false);
    }
  });

  it('the grip\'s arrows are the grip\'s (prevented by it), and Tab reaches the page as before', () => {
    explained();
    for (const k of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) expect(key(grip(), 'keydown', k).defaultPrevented, k).toBe(true);
    const tab = key(grip(), 'keydown', 'Tab');
    expect(tab.defaultPrevented).toBe(false);
    expect(seen).toContain('keydown Tab document capture');
  });

  it('Escape in the empty box closes the box, then the popup', () => {
    explained();
    askButton().click();
    key(input(), 'keydown', 'Escape');
    expect(composer().hidden).toBe(true);
    expect(popupEl().classList.contains('visible')).toBe(true);
    key(simplify(), 'keydown', 'Escape');
    expect(popupEl().classList.contains('visible')).toBe(false);
  });
});

describe('the Explain button host: a typing key or "/" never reaches the page (V12-U7c)', () => {
  it('"a", "Z", "7", "?" and "/" on the button: prevented, no page listener sees the keydown, and the button stays shown', () => {
    buttonUp();
    expect(buttonShown()).toBe(true);
    for (const k of TYPING) {
      const down = key(explain(), 'keydown', k);
      expect(down.defaultPrevented, k).toBe(true);
    }
    expect(seen).toEqual([]);
    expect(buttonShown()).toBe(true);
  });

  it('a character keypress on the button is not seen by the page (stopped, not prevented)', () => {
    buttonUp();
    for (const k of ['a', '/', 'Enter', ' ']) expect(key(explain(), 'keypress', k).defaultPrevented, k).toBe(false);
    expect(seen).toEqual([]);
  });

  it('Space and Enter on the button never reach a page bubble listener (final review Minor 2), and are not prevented', () => {
    buttonUp();
    for (const k of ['Enter', ' ']) {
      seen = [];
      expect(key(explain(), 'keydown', k).defaultPrevented, JSON.stringify(k)).toBe(false);
      expect(seen.filter((line) => line.endsWith('bubble')), JSON.stringify(k)).toEqual([]);
    }
  });

  it('"/" on the button with a popup open does nothing to the popup (the button has no "/" behaviour)', () => {
    explained();
    buttonUp();
    countBoxFocus();
    key(explain(), 'keydown', '/');
    expect(composer().hidden).toBe(true);
    expect(askButton().hidden).toBe(false);
    expect(boxFocuses).toBe(0);
    expect(seen).toEqual([]);
  });

  it('its own keys still work: Escape hides it and the page still gets the Escape; Enter, Space and Tab are untouched', () => {
    buttonUp();
    for (const k of ['Enter', ' ', 'Tab']) expect(key(explain(), 'keydown', k).defaultPrevented, JSON.stringify(k)).toBe(false);
    expect(seen.filter((line) => line.endsWith('document capture'))).toEqual(['keydown Enter document capture', 'keydown   document capture', 'keydown Tab document capture']);
    expect(buttonShown()).toBe(true);
    const escape = key(explain(), 'keydown', 'Escape');
    expect(escape.defaultPrevented).toBe(false);
    expect(buttonShown()).toBe(false);
    expect(seen).toContain('keydown Escape document capture');
  });

  it('shortcuts and IME keys on the button are not taken', () => {
    buttonUp();
    const ctrl = key(explain(), 'keydown', 'c', { ctrlKey: true });
    const ime = key(explain(), 'keydown', 'a', { keyCode: 229 });
    expect(ctrl.defaultPrevented || ime.defaultPrevented).toBe(false);
    expect(seen).toContain('keydown c document capture');
  });

  it('from the page, "a" is untouched while the button shows', () => {
    buttonUp();
    const down = key(doc.getElementById('chat')!, 'keydown', 'a');
    expect(down.defaultPrevented).toBe(false);
    expect(seen).toEqual(['keydown a document capture', 'keydown a body capture', 'keydown a body bubble', 'keydown a document bubble', 'keydown a window bubble']);
    expect(buttonShown()).toBe(true);
  });
});
