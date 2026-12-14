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

describe('the button look (v12, plan section 13, spec item 2)', () => {
  /** The declarations of the first rule whose selector is exactly `selector`. */
  const rule = (selector: string): string => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const body = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, 'm').exec(buttonCss)?.[1];
    expect(body, selector).toBeDefined();
    return body!;
  };

  it('the button is 28 px tall with the mark and "Explain"', () => {
    const css = rule('.explain-button');
    expect(css).toMatch(/\bheight:\s*28px;/);
    expect(css).toMatch(/box-sizing:\s*border-box;/);
    const el = container.querySelector('.explain-button')!;
    // The mark first (16 px, decorative), then the word; the accessible name stays "Explain".
    const svg = el.querySelector('svg')!;
    expect(svg).not.toBeNull();
    expect(svg.getAttribute('width')).toBe('16');
    expect(svg.getAttribute('height')).toBe('16');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.getAttribute('focusable')).toBe('false');
    expect(el.firstElementChild).toBe(svg);
    expect(el.textContent).toBe('Explain');
    expect(el.getAttribute('aria-label')).toBeNull();
  });

  it('is a solid Strong pill with Strong-text words', () => {
    const css = rule('.explain-button');
    expect(css).toMatch(/background:\s*var\(--gl-strong\);/);
    expect(css).toMatch(/\bcolor:\s*var\(--gl-strong-text\);/);
    expect(css).toMatch(/border-radius:\s*999px;/);
  });

  it('the button takes the dark look on a dark page', async () => {
    const { TOKENS } = await import('./theme');
    const el = container.querySelector('.explain-button')!;
    button.show(rect, 'dark');
    expect(el.getAttribute('data-theme')).toBe('dark');
    // Same rule, different variables: the dark block makes the pill light with dark words.
    const dark = new RegExp('\\[data-theme="dark"\\]\\s*\\{([^}]*)\\}').exec(buttonCss)![1]!;
    expect(dark).toContain(`--gl-strong: ${TOKENS.dark.strong};`);
    expect(dark).toContain(`--gl-strong-text: ${TOKENS.dark.strongText};`);
    expect(TOKENS.dark.strong).not.toBe(TOKENS.light.strong);
  });

  it('the button has a 1 px controlBorder outline in both themes', async () => {
    const { TOKENS } = await import('./theme');
    expect(rule('.explain-button')).toMatch(/border:\s*1px solid var\(--gl-control-border\);/);
    for (const mode of ['light', 'dark'] as const) {
      const block = new RegExp(`\\[data-theme="${mode}"\\]\\s*\\{([^}]*)\\}`).exec(buttonCss)![1]!;
      expect(block).toContain(`--gl-control-border: ${TOKENS[mode].controlBorder};`);
    }
  });

  it('hover is made from table tokens only', () => {
    expect(rule('.explain-button:hover')).toContain('color-mix(in srgb, var(--gl-strong) 85%, var(--gl-surface))');
  });

  it('the Explain button is at least 24 × 24 and has the 2 px Strong focus ring (v12 Task 5)', () => {
    expect(rule('.explain-button')).toMatch(/\bheight:\s*28px;/);
    expect(rule('.explain-button')).toMatch(/min-width:\s*(2[4-9]|[3-9]\d)px;/);
    expect(rule('.explain-button:focus-visible')).toMatch(/outline:\s*2px solid var\(--gl-strong\);/);
    expect(rule('.explain-button:focus-visible')).toMatch(/outline-offset:\s*\d+px;/);
  });

  it('shows as a flex row so the mark sits before the word, and stays hidden until shown', () => {
    expect(rule('.explain-button')).toMatch(/display:\s*none;/);
    expect(rule('.explain-button.visible')).toMatch(/display:\s*inline-flex;/);
    expect(rule('.explain-button.visible')).toMatch(/align-items:\s*center;/);
  });
});
