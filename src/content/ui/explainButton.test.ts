// The floating Explain button in a linkedom DOM, with WXT's createShadowRootUi stubbed as in
// popup.test.ts. Live check B10 (Gemini app): Escape did not hide the button. We never had an Escape
// handler for it; on other sites the page itself may clear the selection on Escape.

import { beforeAll, describe, expect, it } from 'vitest';
import { parseHTML } from 'linkedom';
import type { ExplainButtonHandle } from './explainButton';

let button: ExplainButtonHandle;
let container: HTMLElement;
let doc: Document;
let win: Window & Record<string, unknown>;
const windowListeners: { type: string; capture: boolean }[] = [];
/** The CSS the button handed to createShadowRootUi. */
let buttonCss = '';

const rect = { top: 10, bottom: 20, left: 10, right: 50, width: 40, height: 10 } as DOMRect;

beforeAll(async () => {
  const { window, document } = parseHTML('<!doctype html><html><body><p id="chat">chat text</p></body></html>');
  win = window as unknown as Window & Record<string, unknown>;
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
    buttonCss = options.css ?? '';
    return { mount: () => options.onMount(container, { host: container }) };
  };
  const add = window.addEventListener.bind(window);
  (window as unknown as Record<string, unknown>).addEventListener = (type: string, listener: never, options?: unknown) => {
    windowListeners.push({ type, capture: options === true || (typeof options === 'object' && !!(options as { capture?: boolean })?.capture) });
    return add(type, listener, options as never);
  };
  const { createExplainButton } = await import('./explainButton');
  button = await createExplainButton({} as never, () => undefined);
});

const visible = () => container.querySelector('.explain-button')!.classList.contains('visible');

function key(target: EventTarget, props: Record<string, unknown>): Event {
  const event = new (win.Event as unknown as typeof Event)('keydown', { bubbles: true, cancelable: true });
  Object.assign(event, props);
  target.dispatchEvent(event);
  return event;
}

describe('Escape hides the floating button', () => {
  it('listens on window in the capture phase, so a page that stops Escape cannot hide it from us', () => {
    // linkedom has no capture phase, so the "page stops it" case itself can only be checked live.
    expect(windowListeners).toContainEqual({ type: 'keydown', capture: true });
  });

  it('hides it, and leaves the Escape to the page', () => {
    button.show(rect, 'light');
    const event = key(doc.getElementById('chat')!, { key: 'Escape' });
    expect(visible()).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });

  it('leaves it for other keys, and while an IME is composing', () => {
    button.show(rect, 'light');
    key(doc.body, { key: 'a' });
    expect(visible()).toBe(true);
    key(doc.body, { key: 'Escape', isComposing: true });
    expect(visible()).toBe(true);
    key(doc.body, { key: 'Escape' });
    expect(visible()).toBe(false);
  });
});

describe('the button follows the theme (v12, plan section 9)', () => {
  it('show sets the theme it is given, and its shadow root gets both modes', async () => {
    const { themeCss } = await import('./theme');
    expect(buttonCss).toContain(themeCss());
    const el = container.querySelector('.explain-button')!;
    button.show(rect, 'dark');
    expect(el.getAttribute('data-theme')).toBe('dark');
    button.show(rect, 'light');
    expect(el.getAttribute('data-theme')).toBe('light');
  });
});
