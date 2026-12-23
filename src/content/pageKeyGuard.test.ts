// Task 16b: the decision of ChatGPT's early page-world key guard, as a pure function (key-like input and a
// composed path of plain objects -> take or not). The guard itself (installPageKeyGuard) and its hand-back
// through the real popup code are tested in ui/popupPageGuard.test.ts.

import { describe, expect, it } from 'vitest';
import { BUTTON_HOST_TAG, GUARD_HANDBACK_EVENT, POPUP_HOST_TAG, guardTakes, handBackHost, isTypingKey, type GuardKey } from './pageKeyGuard';

function keyOf(key: string, props: Partial<GuardKey> = {}): GuardKey {
  return { key, ctrlKey: false, metaKey: false, altKey: false, isComposing: false, keyCode: 0, ...props };
}

const host = { localName: POPUP_HOST_TAG };
const body = { localName: 'body' };
const html = { localName: 'html' };
const doc = {}; // document and window have no localName
const win = {};
const shadowRoot = {};
const popupRoot = { localName: 'div' };

/** A composed path from `target` inside our popup (open shadow root) out to the window. */
function popupPath(target: object): object[] {
  return [target, popupRoot, shadowRoot, host, body, html, doc, win];
}

const simplify = { localName: 'button' };
const grip = { localName: 'div' };
const ourBox = { localName: 'textarea' };

describe('the guard names (fixed strings shared by both worlds)', () => {
  it('the host tag is the popup custom element, never renamed (CLAUDE.md)', () => {
    expect(POPUP_HOST_TAG).toBe('highlight-explainer-popup');
  });

  it('the Explain button host tag is its custom element, never renamed (CLAUDE.md)', () => {
    expect(BUTTON_HOST_TAG).toBe('highlight-explainer-button');
  });

  it('the hand-back event has a fixed name of our own', () => {
    expect(GUARD_HANDBACK_EVENT).toBe('gloss-ai:popup-key');
  });
});

describe('isTypingKey: printable keys with no Ctrl, Meta or Alt', () => {
  it.each(['a', 'Z', '7', '/', '?', '.', 'é', 'ß', '€', '😀'])('takes %j', (key) => {
    expect(isTypingKey(keyOf(key))).toBe(true);
  });

  it('Shift is allowed (capitals, "?")', () => {
    const shifted = { ...keyOf('A'), shiftKey: true };
    expect(isTypingKey(shifted)).toBe(true);
  });

  it.each([' ', 'Enter', 'Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace', 'Delete', 'Home', 'End', 'PageUp', 'PageDown', 'F5', 'Shift', 'Control', 'Dead', 'Unidentified', 'Process', ''])(
    'leaves %j',
    (key) => {
      expect(isTypingKey(keyOf(key))).toBe(false);
    },
  );

  it('leaves whitespace characters (Space and a non-breaking space)', () => {
    expect(isTypingKey(keyOf('\u00a0'))).toBe(false);
  });

  it.each(['ctrlKey', 'metaKey', 'altKey'] as const)('leaves a character with %s (a shortcut)', (modifier) => {
    expect(isTypingKey(keyOf('a', { [modifier]: true }))).toBe(false);
    expect(isTypingKey(keyOf('/', { [modifier]: true }))).toBe(false);
  });

  it('takes an AltGr character (Ctrl and Alt both set, with the AltGraph state), which types text', () => {
    const altGr = keyOf('@', { ctrlKey: true, altKey: true, getModifierState: (k: string) => k === 'AltGraph' });
    expect(isTypingKey(altGr)).toBe(true);
  });

  it('leaves AltGr with Meta, and Ctrl+Alt without the AltGraph state', () => {
    expect(isTypingKey(keyOf('@', { ctrlKey: true, altKey: true, metaKey: true, getModifierState: (k: string) => k === 'AltGraph' }))).toBe(false);
    expect(isTypingKey(keyOf('@', { ctrlKey: true, altKey: true, getModifierState: () => false }))).toBe(false);
  });

  it('leaves any key during IME composition (isComposing, or keyCode 229)', () => {
    expect(isTypingKey(keyOf('a', { isComposing: true }))).toBe(false);
    expect(isTypingKey(keyOf('a', { keyCode: 229 }))).toBe(false);
  });
});

describe('guardTakes: a typing key whose target is a control of our popup, never our text box', () => {
  it.each([
    ['Simplify', simplify],
    ['the header grip', grip],
    ['the popup root', popupRoot],
  ])('takes "a" and "/" on %s', (_name, target) => {
    expect(guardTakes(keyOf('a'), popupPath(target))).toBe(true);
    expect(guardTakes(keyOf('/'), popupPath(target))).toBe(true);
  });

  it('leaves every key in our text box (typing there must work)', () => {
    for (const k of ['a', '/', ' ', 'Enter']) expect(guardTakes(keyOf(k), popupPath(ourBox))).toBe(false);
  });

  it('leaves any editable target inside the popup (an input, a contenteditable)', () => {
    expect(guardTakes(keyOf('a'), popupPath({ localName: 'input' }))).toBe(false);
    expect(guardTakes(keyOf('a'), popupPath({ localName: 'div', isContentEditable: true }))).toBe(false);
  });

  it('leaves keys on the page: no host in the path', () => {
    const composer = { localName: 'div', isContentEditable: true };
    expect(guardTakes(keyOf('a'), [composer, body, html, doc, win])).toBe(false);
    expect(guardTakes(keyOf('a'), [body, html, doc, win])).toBe(false);
    expect(guardTakes(keyOf('/'), [{ localName: 'button' }, body, html, doc, win])).toBe(false);
  });

  it('leaves a key whose target is the host itself (a closed shadow root: it cannot tell the box from a control)', () => {
    expect(guardTakes(keyOf('a'), [host, body, html, doc, win])).toBe(false);
  });

  it('a host with another tag is not ours to guard', () => {
    const other = { localName: 'some-other-widget' };
    expect(guardTakes(keyOf('a'), [{ localName: 'button' }, shadowRoot, other, body, html, doc, win])).toBe(false);
  });

  it('leaves non-typing keys on a popup control: Space, Enter, Escape, Tab, arrows', () => {
    for (const k of [' ', 'Enter', 'Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
      expect(guardTakes(keyOf(k), popupPath(grip)), k).toBe(false);
    }
  });

  it('leaves a shortcut and an IME key on a popup control', () => {
    expect(guardTakes(keyOf('a', { ctrlKey: true }), popupPath(simplify))).toBe(false);
    expect(guardTakes(keyOf('a', { isComposing: true }), popupPath(simplify))).toBe(false);
  });

  it('an empty path (an event not being dispatched) is never taken', () => {
    expect(guardTakes(keyOf('a'), [])).toBe(false);
  });
});

describe('guardTakes on the Explain button host (Task 16c, live check V12-U7c)', () => {
  const buttonHost = { localName: BUTTON_HOST_TAG };
  const explain = { localName: 'button' };
  /** A composed path from `target` inside the Explain button's open shadow root out to the window. */
  const buttonPath = (target: object): object[] => [target, shadowRoot, buttonHost, body, html, doc, win];

  it('takes "a", "Z", "7" and "/" on the Explain button', () => {
    for (const k of ['a', 'Z', '7', '/']) expect(guardTakes(keyOf(k), buttonPath(explain)), k).toBe(true);
  });

  it('leaves the keys the button uses or the page needs: Space, Enter, Escape, Tab, arrows', () => {
    for (const k of [' ', 'Enter', 'Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
      expect(guardTakes(keyOf(k), buttonPath(explain)), k).toBe(false);
    }
  });

  it('leaves a shortcut and an IME key on the button', () => {
    expect(guardTakes(keyOf('a', { ctrlKey: true }), buttonPath(explain))).toBe(false);
    expect(guardTakes(keyOf('a', { isComposing: true }), buttonPath(explain))).toBe(false);
  });

  it('leaves a key whose target is the button host itself (a closed root)', () => {
    expect(guardTakes(keyOf('a'), [buttonHost, body, html, doc, win])).toBe(false);
  });
});

describe('handBackHost: only the popup gets a taken key back (the Explain button has no key behaviour)', () => {
  const buttonHost = { localName: BUTTON_HOST_TAG };

  it('a key taken in the popup is handed back to the popup host', () => {
    expect(handBackHost(popupPath(simplify))).toBe(host);
  });

  it('a key taken on the Explain button is handed back to nothing', () => {
    expect(handBackHost([{ localName: 'button' }, shadowRoot, buttonHost, body, html, doc, win])).toBeNull();
  });

  it('a path with no host of ours: nothing', () => {
    expect(handBackHost([body, html, doc, win])).toBeNull();
    expect(handBackHost([])).toBeNull();
  });
});
