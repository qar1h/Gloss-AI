// A selection that touches our own popup or button must never bring up Explain. The shapes come
// from a Playwright probe of Chrome 155 (v10 plan, "Task 2 probe results"): a selection made
// inside the shadow root is reported collapsed at the host's parent, but a drag that starts in
// the page and ends in the popup is a real selection whose focus node is the host element itself.

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseHTML } from 'linkedom';
import { getCurrentSelectionInfo, isInsideHosts, onSelectionReshow, type SelectionInfo } from './selection';

let document: Document;
let pageText: Node;
let host: HTMLElement;
let shadowText: Node;
let nestedShadowText: Node;
let otherShadowText: Node;

beforeAll(() => {
  ({ document } = parseHTML('<!doctype html><html><body><p id="page">Page text</p></body></html>') as unknown as {
    document: Document;
  });
  pageText = document.getElementById('page')!.firstChild!;

  host = document.createElement('highlight-explainer-popup');
  document.body.append(host);
  const shadow = host.attachShadow({ mode: 'open' });
  const answer = document.createElement('p');
  answer.textContent = 'Popup answer';
  shadow.append(answer);
  shadowText = answer.firstChild!;

  const inner = document.createElement('inner-widget');
  shadow.append(inner);
  const innerShadow = inner.attachShadow({ mode: 'open' });
  const deep = document.createElement('span');
  deep.textContent = 'deep';
  innerShadow.append(deep);
  nestedShadowText = deep.firstChild!;

  const other = document.createElement('other-widget');
  document.body.append(other);
  const otherShadow = other.attachShadow({ mode: 'open' });
  const p = document.createElement('p');
  p.textContent = 'not ours';
  otherShadow.append(p);
  otherShadowText = p.firstChild!;
});

describe('isInsideHosts', () => {
  it('a text node inside the host shadow root is inside', () => {
    expect(isInsideHosts(shadowText, [host])).toBe(true);
  });
  it('the host itself is inside (a drag from the page into the popup ends on the host)', () => {
    expect(isInsideHosts(host, [host])).toBe(true);
  });
  it('a node in a shadow root nested inside the host is inside', () => {
    expect(isInsideHosts(nestedShadowText, [host])).toBe(true);
  });
  it('page text is not inside', () => {
    expect(isInsideHosts(pageText, [host])).toBe(false);
  });
  it('null is not inside', () => {
    expect(isInsideHosts(null, [host])).toBe(false);
  });
  it('a node in somebody else shadow root is not inside', () => {
    expect(isInsideHosts(otherShadowText, [host])).toBe(false);
  });
  it('the host parent is not inside (Chrome reports a selection in the popup as collapsed there)', () => {
    expect(isInsideHosts(document.body, [host])).toBe(false);
  });
});

describe('getCurrentSelectionInfo', () => {
  function stubSelection(anchorNode: Node, focusNode: Node, text: string): void {
    const range = {
      startContainer: anchorNode,
      endContainer: focusNode,
      getBoundingClientRect: () => ({ top: 0, bottom: 17, left: 0, right: 432, width: 432, height: 17 }),
    };
    (globalThis as unknown as { window: unknown }).window = {
      getSelection: () => ({
        isCollapsed: false,
        rangeCount: 1,
        anchorNode,
        focusNode,
        toString: () => text,
        getRangeAt: () => range,
      }),
    };
  }

  it('a drag from the page into the popup (focus = host) is ignored', () => {
    stubSelection(pageText, host, 'Page text\n\n');
    expect(getCurrentSelectionInfo([host])).toBeNull();
  });

  it('a selection inside the popup text is ignored', () => {
    stubSelection(shadowText, shadowText, 'Popup answer');
    expect(getCurrentSelectionInfo([host])).toBeNull();
  });

  it('a selection in the page alone is still reported', () => {
    stubSelection(pageText, pageText, 'Page text');
    expect(getCurrentSelectionInfo([host])?.text).toBe('Page text');
  });

  it('with no hosts given, behaviour is unchanged', () => {
    stubSelection(pageText, host, 'Page text\n\n');
    expect(getCurrentSelectionInfo()?.text).toBe('Page text');
  });
});

// v12 Task 5 (decided 2026-12-14, from the Task 2 live run): Escape hides the Explain button and
// leaves the text selected. The button only appears on a selectionchange, and a press-drag inside
// an existing selection starts the browser's drag of that text, so the selection never changes and
// the button stayed hidden. The next mouse-up, key-up or drag end with text still selected shows it.
describe('after Escape, a mouse-up or key-up with text still selected shows the Explain button again', () => {
  let target: EventTarget;
  let shown: string[];
  let popupOpen: boolean;
  let stop: () => void;
  let selected: { anchor: Node; focus: Node; text: string; collapsed?: boolean } | null;

  beforeEach(() => {
    vi.useFakeTimers();
    target = new EventTarget();
    shown = [];
    popupOpen = false;
    selected = { anchor: pageText, focus: pageText, text: 'Page text' };
    (globalThis as unknown as { window: unknown }).window = {
      getSelection: () =>
        selected && {
          isCollapsed: selected.collapsed ?? false,
          rangeCount: 1,
          anchorNode: selected.anchor,
          focusNode: selected.focus,
          toString: () => selected!.text,
          getRangeAt: () => ({
            startContainer: selected!.anchor,
            endContainer: selected!.focus,
            getBoundingClientRect: () => ({ top: 0, bottom: 17, left: 0, right: 80, width: 80, height: 17 }),
          }),
        },
    };
    stop = onSelectionReshow(
      (info: SelectionInfo) => void shown.push(info.text),
      () => !popupOpen,
      () => [host],
      target,
    );
  });

  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  function send(type: string, props: Record<string, unknown> = {}): void {
    target.dispatchEvent(Object.assign(new Event(type), props));
    vi.runAllTimers(); // the check waits for the browser to settle the selection after the event
  }

  it('a mouse-up, a key-up or the end of a drag shows it again, at the selection', () => {
    send('mouseup');
    expect(shown).toEqual(['Page text']);
    send('keyup', { key: 'Shift' });
    expect(shown).toEqual(['Page text', 'Page text']);
    send('dragend');
    expect(shown).toHaveLength(3);
  });

  it('waits for the selection to settle: a click that collapses it shows nothing', () => {
    target.dispatchEvent(new Event('mouseup'));
    selected!.collapsed = true; // the browser collapses a clicked selection after mouseup
    vi.runAllTimers();
    expect(shown).toEqual([]);
  });

  it('Escape itself (its key-up) does not bring it back', () => {
    send('keyup', { key: 'Escape' });
    expect(shown).toEqual([]);
  });

  it('never while a popup is open, checked at the event and again before showing', () => {
    popupOpen = true;
    send('mouseup');
    expect(shown).toEqual([]);
    // A click on the popup's × closes it between the mouse-up and the check: still nothing.
    target.dispatchEvent(new Event('mouseup'));
    popupOpen = false;
    vi.runAllTimers();
    expect(shown).toEqual([]);
    // The other way round too: open by the time of the check.
    target.dispatchEvent(new Event('mouseup'));
    popupOpen = true;
    vi.runAllTimers();
    expect(shown).toEqual([]);
  });

  it('nothing for a collapsed or empty selection, no selection, or one touching our popup or button', () => {
    selected = { anchor: pageText, focus: pageText, text: 'Page text', collapsed: true };
    send('mouseup');
    selected = { anchor: pageText, focus: pageText, text: '   ' };
    send('mouseup');
    selected = null;
    send('keyup', { key: 'a' });
    selected = { anchor: pageText, focus: host, text: 'Page text' }; // a drag from the page into the popup
    send('mouseup');
    selected = { anchor: shadowText, focus: shadowText, text: 'Popup answer' };
    send('keyup', { key: 'a' });
    expect(shown).toEqual([]);
  });

  it('stops listening when unsubscribed', () => {
    stop();
    send('mouseup');
    expect(shown).toEqual([]);
  });
});
