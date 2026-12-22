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

/** A stand-in for the selection's Range: where it is on screen now (`at`), and whether it collapsed. */
const fake = {
  at: { ...rect } as { top: number; bottom: number; left: number; right: number },
  collapsed: false,
  /** The node the range starts in: a stand-in that is on the page, or a real element (M2). */
  container: { isConnected: true } as unknown,
  /** Its line rects (getClientRects), when not just its box (fix round 4, M8). */
  lines: null as { top: number; bottom: number; left: number; right: number }[] | null,
};
const fakeRange = (): Range => {
  const r = {
    get collapsed() {
      return fake.collapsed;
    },
    get startContainer() {
      return fake.container;
    },
    getBoundingClientRect: () => ({ ...fake.at, width: fake.at.right - fake.at.left, height: fake.at.bottom - fake.at.top }),
    getClientRects: () =>
      fake.lines ? fake.lines.map((l) => ({ ...l, width: l.right - l.left, height: l.bottom - l.top })) : [r.getBoundingClientRect()],
    cloneRange: () => r,
  };
  return r as unknown as Range;
};
const sel = () => ({ range: fakeRange(), rect });

/** The page's MutationObservers (a stand-in; linkedom's would run on a microtask). */
const observers: { callback: () => void; target: unknown; options: unknown; connected: boolean }[] = [];
class FakeMutationObserver {
  private readonly entry: (typeof observers)[number];
  constructor(callback: () => void) {
    this.entry = { callback, target: null, options: null, connected: false };
    observers.push(this.entry);
  }
  observe(target: unknown, options: unknown) {
    Object.assign(this.entry, { target, options, connected: true });
  }
  disconnect() {
    this.entry.connected = false;
  }
}
const connected = () => observers.filter((o) => o.connected);
/** Frames asked for and not run yet. */
let frames: (() => void)[] = [];
const runFrames = () => {
  const now = frames;
  frames = [];
  for (const f of now) f();
};
/** The test's conversation root: undefined = #conversation, null = the adapter has none. */
let rootOverride: Element | null | undefined;
let chipRects: { top: number; bottom: number; left: number; right: number }[] = [];
/** The options the button was made with; a test may set `predictChips` (it is read at every placement). */
const buttonOptions: import('./explainButton').ExplainButtonOptions = {
  chips: () => chipRects,
  container: () => (rootOverride === undefined ? doc.getElementById('conversation') : rootOverride),
};

beforeAll(async () => {
  const { window, document } = parseHTML('<!doctype html><html><body><div id="conversation"><p id="chat">chat text</p><div id="bar"><textarea id="field"></textarea></div></div><div id="composer"><textarea id="box"></textarea></div></body></html>');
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
  g.MutationObserver = FakeMutationObserver;
  Object.assign(window, {
    innerWidth: 1200,
    innerHeight: 800,
    requestAnimationFrame: (f: () => void) => frames.push(f),
    cancelAnimationFrame: () => undefined,
  });
  const { createExplainButton } = await import('./explainButton');
  button = await createExplainButton({} as never, () => undefined, buttonOptions);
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
    button.show(sel(), 'light');
    const event = key(doc.getElementById('chat')!, { key: 'Escape' });
    expect(visible()).toBe(false);
    expect(event.defaultPrevented).toBe(false);
  });

  it('leaves it for other keys, and while an IME is composing', () => {
    button.show(sel(), 'light');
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
    button.show(sel(), 'dark');
    expect(el.getAttribute('data-theme')).toBe('dark');
    button.show(sel(), 'light');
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
    button.show(sel(), 'dark');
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

describe('the button keeps clear of the site chip and follows the selection (v12 Task 12, D5 A, D13 A)', () => {
  const el = () => container.querySelector('.explain-button') as HTMLElement;
  const top = () => el().style.top;
  const left = () => el().style.left;
  const scroll = () => doc.dispatchEvent(new (win.Event as unknown as typeof Event)('scroll'));
  const resize = () => win.dispatchEvent(new (win.Event as unknown as typeof Event)('resize'));
  const reset = () => {
    button.hide();
    frames = [];
    chipRects = [];
    fake.at = { top: 200, bottom: 220, left: 300, right: 500 };
    fake.collapsed = false;
    fake.container = { isConnected: true };
    fake.lines = null;
  };

  it("shows at today's spot with no chip", () => {
    reset();
    button.show(sel(), 'light');
    expect(visible()).toBe(true);
    expect([top(), left()]).toEqual(['226px', '300px']);
  });

  it('a chip already there moves it at once', () => {
    reset();
    chipRects = [{ left: 300, top: 228, right: 520, bottom: 276 }];
    button.show(sel(), 'light');
    expect([top(), left()]).toEqual([`${200 - 6 - 28}px`, '300px']);
  });

  it('a chip added after the button shows moves the button (mutation observer)', () => {
    reset();
    button.show(sel(), 'light');
    expect(top()).toBe('226px');
    const [observer] = connected();
    expect(connected()).toHaveLength(1);
    expect(observer!.target).toBe(doc.body);
    expect(observer!.options).toMatchObject({ childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
    // The chip arrives late (ChatGPT ~320 ms, the Gemini app ~0.44 s), under the selection.
    chipRects = [{ left: 300, top: 228, right: 520, bottom: 276 }];
    observer!.callback();
    observer!.callback(); // two mutations, one frame
    expect(frames).toHaveLength(1);
    runFrames();
    expect(top()).toBe(`${200 - 6 - 28}px`);
  });

  it('the observer disconnects when the button hides, and the page listeners go too', () => {
    reset();
    const docRemoved: string[] = [];
    const winRemoved: string[] = [];
    const docRemove = doc.removeEventListener.bind(doc);
    const winRemove = win.removeEventListener.bind(win);
    (doc as unknown as Record<string, unknown>).removeEventListener = (type: string, l: never, o?: never) => {
      docRemoved.push(type);
      return docRemove(type, l, o);
    };
    (win as unknown as Record<string, unknown>).removeEventListener = (type: string, l: never, o?: never) => {
      winRemoved.push(type);
      return winRemove(type, l, o);
    };
    try {
      button.show(sel(), 'light');
      expect(connected()).toHaveLength(1);
      button.hide();
      expect(connected()).toHaveLength(0);
      expect(docRemoved).toContain('scroll');
      expect(winRemoved).toContain('resize');
      // Nothing places it again: a scroll does not bring it back.
      scroll();
      runFrames();
      expect(visible()).toBe(false);
    } finally {
      (doc as unknown as Record<string, unknown>).removeEventListener = docRemove;
      (win as unknown as Record<string, unknown>).removeEventListener = winRemove;
    }
  });

  it('a second show while shown keeps one observer', () => {
    reset();
    button.show(sel(), 'light');
    button.show(sel(), 'light');
    expect(connected()).toHaveLength(1);
  });

  it('follows the selection on scroll, at most once per frame', () => {
    reset();
    button.show(sel(), 'light');
    fake.at = { top: 100, bottom: 120, left: 300, right: 500 };
    scroll();
    scroll();
    expect(frames).toHaveLength(1);
    expect(top()).toBe('226px'); // not before the frame
    runFrames();
    expect(top()).toBe('126px');
  });

  it('hides while the selection is off screen and comes back', () => {
    reset();
    button.show(sel(), 'light');
    fake.at = { top: -80, bottom: -60, left: 300, right: 500 };
    scroll();
    runFrames();
    expect(visible()).toBe(false);
    fake.at = { top: 900, bottom: 920, left: 300, right: 500 };
    scroll();
    runFrames();
    expect(visible()).toBe(false);
    fake.at = { top: 300, bottom: 320, left: 300, right: 500 };
    scroll();
    runFrames();
    expect(visible()).toBe(true);
    expect(top()).toBe('326px');
  });

  it('a collapsed range hides it', () => {
    reset();
    button.show(sel(), 'light');
    fake.collapsed = true;
    scroll();
    runFrames();
    expect(visible()).toBe(false);
  });

  it('fix round 1, M1: a collapsed range lets the watchers go, and a new selection still shows the button', () => {
    reset();
    button.show(sel(), 'light');
    expect(connected()).toHaveLength(1);
    fake.collapsed = true;
    doc.body.append(doc.createElement('div')); // the re-render (stand-in: the observer is the fake)
    connected()[0]!.callback();
    runFrames();
    expect(visible()).toBe(false);
    expect(connected()).toHaveLength(0);
    // Nothing brings it back on its own: a scroll schedules no frame.
    scroll();
    expect(frames).toHaveLength(0);
    // A new selection (a selection change or a reshow) shows it again, watched again.
    fake.collapsed = false;
    button.show(sel(), 'light');
    expect(visible()).toBe(true);
    expect(connected()).toHaveLength(1);
  });

  it('fix round 1, M1: words that left the page (a chat switch) hide it and let the watchers go', () => {
    reset();
    button.show(sel(), 'light');
    fake.container = { isConnected: false };
    scroll();
    runFrames();
    expect(visible()).toBe(false);
    expect(connected()).toHaveLength(0);
    fake.container = { isConnected: true };
    button.show(sel(), 'light');
    expect(visible()).toBe(true);
  });

  it('fix round 1, M1: off screen keeps watching (it comes back), unlike a collapsed range', () => {
    reset();
    button.show(sel(), 'light');
    fake.at = { top: -80, bottom: -60, left: 300, right: 500 };
    scroll();
    runFrames();
    expect(visible()).toBe(false);
    expect(connected()).toHaveLength(1);
  });

  it("fix round 1, M2: hides while the words are outside their scroller's visible area (under a header or the composer)", () => {
    reset();
    // The chat scrolls in a box from y 80 to 680, between a header and a composer.
    const scroller = doc.createElement('div');
    const p = doc.createElement('p');
    p.textContent = 'words';
    scroller.append(p);
    doc.body.append(scroller);
    Object.defineProperties(scroller, {
      scrollHeight: { value: 3000 },
      clientHeight: { value: 600 },
      clientTop: { value: 0 },
      getBoundingClientRect: { value: () => ({ top: 80, bottom: 680, left: 0, right: 800, width: 800, height: 600 }) },
    });
    const g = globalThis as unknown as Record<string, unknown>;
    const before = g.getComputedStyle;
    g.getComputedStyle = (e: Element) => ({ overflowY: e === (scroller as unknown as Element) ? 'auto' : 'visible' });
    try {
      fake.container = p.firstChild;
      button.show(sel(), 'light');
      expect(visible()).toBe(true);
      // Scrolled up under the header: the rect is in the window, above the box.
      fake.at = { top: 30, bottom: 51, left: 300, right: 500 };
      scroll();
      runFrames();
      expect(visible()).toBe(false);
      expect(connected()).toHaveLength(1);
      // Under the composer, below the box.
      fake.at = { top: 700, bottom: 721, left: 300, right: 500 };
      scroll();
      runFrames();
      expect(visible()).toBe(false);
      // Cut by the box's top edge: shown.
      fake.at = { top: 70, bottom: 91, left: 300, right: 500 };
      scroll();
      runFrames();
      expect(visible()).toBe(true);
      // Back inside.
      fake.at = { top: 300, bottom: 320, left: 300, right: 500 };
      scroll();
      runFrames();
      expect(visible()).toBe(true);
      expect(top()).toBe('326px');
    } finally {
      g.getComputedStyle = before;
      scroller.remove();
    }
  });

  it('fix round 2 (I1, M5): a 1 px sideways-only block is skipped, and an inner code scroller is clipped by the chat box', () => {
    reset();
    const chat = doc.createElement('div');
    const pre = doc.createElement('pre'); // sideways only: overflow-y computes to auto, 1 px of rounding
    const code = doc.createElement('div'); // a real vertical scroller (max-height)
    const p = doc.createElement('p');
    p.textContent = 'words';
    const q = doc.createElement('span');
    q.textContent = 'code words';
    pre.append(p);
    code.append(q);
    chat.append(pre, code);
    doc.body.append(chat);
    const area = (top: number, height: number) => ({
      clientHeight: { value: height },
      clientTop: { value: 0 },
      getBoundingClientRect: { value: () => ({ top, bottom: top + height, left: 0, right: 800, width: 800, height }) },
    });
    Object.defineProperties(chat, { scrollHeight: { value: 3000 }, ...area(80, 640) });
    Object.defineProperties(pre, { scrollHeight: { value: 77 }, ...area(300, 76) });
    const codeTop = { value: 400 };
    Object.defineProperties(code, {
      scrollHeight: { value: 900 },
      clientHeight: { value: 200 },
      clientTop: { value: 0 },
      getBoundingClientRect: { value: () => ({ top: codeTop.value, bottom: codeTop.value + 200, left: 0, right: 800, width: 800, height: 200 }) },
    });
    const g = globalThis as unknown as Record<string, unknown>;
    const before = g.getComputedStyle;
    const scrolling = new Set<unknown>([chat, pre, code]);
    g.getComputedStyle = (e: Element) => ({ overflowY: scrolling.has(e) ? 'auto' : 'visible' });
    try {
      // The last line of the sideways block (300..376): below the word, as on a page with no band.
      fake.container = p.firstChild;
      fake.at = { top: 350, bottom: 371, left: 300, right: 500 };
      button.show(sel(), 'light');
      expect(top()).toBe('377px');
      // Scrolled under the composer (the chat box ends at 720): hidden.
      fake.at = { top: 730, bottom: 751, left: 300, right: 500 };
      scroll();
      runFrames();
      expect(visible()).toBe(false);

      // Words in the inner code scroller; it has moved partly under the composer (only 600..720 shows).
      fake.container = q.firstChild;
      codeTop.value = 600;
      fake.at = { top: 680, bottom: 701, left: 300, right: 500 };
      button.show(sel(), 'light');
      expect(visible()).toBe(true);
      // Below (707..735) would be over the composer (the band is 600..720): above, inside the band.
      expect(top()).toBe(`${680 - 6 - 28}px`);
      // The code box at 600..800 now clipped to 690..720 by the chat box: no room in it, so the chat box
      // alone decides: above the words (over the code line above), never on the words themselves.
      codeTop.value = 690;
      fake.at = { top: 700, bottom: 718, left: 300, right: 500 };
      scroll();
      runFrames();
      expect(visible()).toBe(true);
      expect(top()).toBe(`${700 - 6 - 28}px`);
    } finally {
      g.getComputedStyle = before;
      chat.remove();
    }
  });

  it('fix round 3 (I2): a window-scrolled page, the words in a 60 px code box: below them, not clamped onto them', () => {
    reset();
    const code = doc.createElement('pre');
    const q = doc.createElement('span');
    q.textContent = 'line two';
    code.append(q);
    doc.body.append(code);
    Object.defineProperties(code, {
      scrollHeight: { value: 120 },
      clientHeight: { value: 60 },
      clientTop: { value: 0 },
      getBoundingClientRect: { value: () => ({ top: 300, bottom: 360, left: 0, right: 800, width: 800, height: 60 }), configurable: true },
    });
    // The page itself scrolls (the document is taller than the window).
    const root = doc.documentElement as unknown as Record<string, unknown>;
    Object.defineProperty(doc, 'scrollingElement', { value: root, configurable: true });
    Object.defineProperty(root, 'scrollHeight', { value: 3000, configurable: true });
    Object.defineProperty(root, 'clientHeight', { value: 800, configurable: true });
    const g = globalThis as unknown as Record<string, unknown>;
    const before = g.getComputedStyle;
    g.getComputedStyle = (e: Element) => ({ overflowY: e === (code as unknown) ? 'auto' : 'visible' });
    try {
      fake.container = q.firstChild;
      fake.at = { top: 321, bottom: 338, left: 300, right: 340 };
      button.show(sel(), 'light');
      expect(visible()).toBe(true);
      expect(top()).toBe('344px');
      // The window scrolled the box mostly out of view: a 20 px strip, the words in it. Still shown, below them.
      Object.defineProperty(code, 'getBoundingClientRect', {
        value: () => ({ top: -40, bottom: 20, left: 0, right: 800, width: 800, height: 60 }),
      });
      fake.at = { top: 2, bottom: 18, left: 300, right: 340 };
      scroll();
      runFrames();
      expect(visible()).toBe(true);
      expect(top()).toBe('24px');
      // The words scrolled out of the strip (above it): hidden, though the box still shows 20 px.
      fake.at = { top: -18, bottom: -2, left: 300, right: 340 };
      scroll();
      runFrames();
      expect(visible()).toBe(false);
    } finally {
      g.getComputedStyle = before;
      delete (doc as unknown as Record<string, unknown>).scrollingElement;
      delete root.scrollHeight;
      delete root.clientHeight;
      code.remove();
    }
  });

  it('fix round 4 (M8): a long drag ending 20 px above the chat box bottom shows the button beside its last line', () => {
    reset();
    // The chat scrolls in a box from y 80 to 720; the window does not scroll the page.
    const chat = doc.createElement('div');
    const p = doc.createElement('p');
    p.textContent = 'words';
    chat.append(p);
    doc.body.append(chat);
    Object.defineProperties(chat, {
      scrollHeight: { value: 3000 },
      clientHeight: { value: 640 },
      clientTop: { value: 0 },
      getBoundingClientRect: { value: () => ({ top: 80, bottom: 720, left: 0, right: 1200, width: 1200, height: 640 }) },
    });
    const g = globalThis as unknown as Record<string, unknown>;
    const before = g.getComputedStyle;
    g.getComputedStyle = (e: Element) => ({ overflowY: e === (chat as unknown as Element) ? 'auto' : 'visible' });
    try {
      fake.container = p.firstChild;
      // From above the box down to 700: the last line ("Ships pass") is short; the line above is full width.
      fake.at = { top: 110, bottom: 700, left: 100, right: 1000 };
      fake.lines = [
        { top: 110, bottom: 640, left: 100, right: 1000 },
        { top: 658, bottom: 676, left: 100, right: 1000 },
        { top: 682, bottom: 700, left: 100, right: 180 },
      ];
      button.show(sel(), 'light');
      expect(visible()).toBe(true);
      // 6 px right of the last line; pushed down to keep 6 px under the line above (676 + 6).
      expect(left()).toBe('186px');
      expect(top()).toBe('682px');
    } finally {
      g.getComputedStyle = before;
      chat.remove();
    }
  });

  it('fix round 4 (M8): the left-of-row spot uses the button\'s real, fractional width (offsetWidth rounds it)', () => {
    reset();
    const chat = doc.createElement('div');
    const p = doc.createElement('p');
    p.textContent = 'words';
    chat.append(p);
    doc.body.append(chat);
    Object.defineProperties(chat, {
      scrollHeight: { value: 3000 },
      clientHeight: { value: 640 },
      clientTop: { value: 0 },
      getBoundingClientRect: { value: () => ({ top: 80, bottom: 720, left: 0, right: 1200, width: 1200, height: 640 }) },
    });
    // Chromium measured 90.25 px wide where offsetWidth says 90: the spot left of the row came 5.75 px from it.
    Object.defineProperties(el(), {
      offsetWidth: { value: 90, configurable: true },
      offsetHeight: { value: 28, configurable: true },
      getBoundingClientRect: { value: () => ({ top: 0, bottom: 28, left: 0, right: 90.25, width: 90.25, height: 28 }), configurable: true },
    });
    const g = globalThis as unknown as Record<string, unknown>;
    const before = g.getComputedStyle;
    g.getComputedStyle = (e: Element) => ({ overflowY: e === (chat as unknown as Element) ? 'auto' : 'visible' });
    try {
      fake.container = p.firstChild;
      fake.at = { top: 110, bottom: 700, left: 100, right: 1190 };
      fake.lines = [
        { top: 110, bottom: 640, left: 100, right: 1150 },
        { top: 682, bottom: 700, left: 400, right: 1190 },
      ];
      button.show(sel(), 'light');
      expect(visible()).toBe(true);
      expect(left()).toBe(`${400 - 6 - 90.25}px`);
    } finally {
      g.getComputedStyle = before;
      for (const k of ['offsetWidth', 'offsetHeight', 'getBoundingClientRect']) delete (el() as unknown as Record<string, unknown>)[k];
      chat.remove();
    }
  });

  it('fix round 4 (M9): a chat layout whose document is 3 px taller than the window does not let the button over the composer', () => {
    reset();
    const chat = doc.createElement('div');
    const p = doc.createElement('p');
    p.textContent = 'words';
    chat.append(p);
    doc.body.append(chat);
    Object.defineProperties(chat, {
      scrollHeight: { value: 3000 },
      clientHeight: { value: 640 },
      clientTop: { value: 0 },
      getBoundingClientRect: { value: () => ({ top: 80, bottom: 720, left: 0, right: 1200, width: 1200, height: 640 }) },
    });
    const root = doc.documentElement as unknown as Record<string, unknown>;
    Object.defineProperty(doc, 'scrollingElement', { value: root, configurable: true });
    Object.defineProperty(root, 'scrollHeight', { value: 803, configurable: true });
    Object.defineProperty(root, 'clientHeight', { value: 800, configurable: true });
    const g = globalThis as unknown as Record<string, unknown>;
    const before = g.getComputedStyle;
    g.getComputedStyle = (e: Element) => ({ overflowY: e === (chat as unknown as Element) ? 'auto' : 'visible' });
    try {
      fake.container = p.firstChild;
      // A full-width last line ending at 700: no spot inside the chat box. With the window counted as a
      // scroller the button went under the words, over the composer (706..734); now it hides.
      fake.at = { top: 110, bottom: 700, left: 100, right: 1150 };
      fake.lines = [
        { top: 110, bottom: 676, left: 100, right: 1150 },
        { top: 682, bottom: 700, left: 100, right: 1150 },
      ];
      button.show(sel(), 'light');
      expect(visible()).toBe(false);
    } finally {
      g.getComputedStyle = before;
      delete (doc as unknown as Record<string, unknown>).scrollingElement;
      delete root.scrollHeight;
      delete root.clientHeight;
      chat.remove();
    }
  });

  it('fix round 2 (M5): words still inside an inner scroller but under the composer are hidden', () => {
    reset();
    const chat = doc.createElement('div');
    const code = doc.createElement('div');
    const q = doc.createElement('span');
    q.textContent = 'code words';
    code.append(q);
    chat.append(code);
    doc.body.append(chat);
    Object.defineProperties(chat, {
      scrollHeight: { value: 3000 },
      clientHeight: { value: 640 },
      clientTop: { value: 0 },
      getBoundingClientRect: { value: () => ({ top: 80, bottom: 720, left: 0, right: 800, width: 800, height: 640 }) },
    });
    Object.defineProperties(code, {
      scrollHeight: { value: 900 },
      clientHeight: { value: 200 },
      clientTop: { value: 0 },
      getBoundingClientRect: { value: () => ({ top: 650, bottom: 850, left: 0, right: 800, width: 800, height: 200 }) },
    });
    const g = globalThis as unknown as Record<string, unknown>;
    const before = g.getComputedStyle;
    g.getComputedStyle = (e: Element) => ({ overflowY: e === (chat as unknown) || e === (code as unknown) ? 'auto' : 'visible' });
    try {
      fake.container = q.firstChild;
      fake.at = { top: 760, bottom: 781, left: 300, right: 500 }; // inside the code block's area, under the composer
      button.show(sel(), 'light');
      expect(visible()).toBe(false);
    } finally {
      g.getComputedStyle = before;
      chat.remove();
    }
  });

  describe('fix round 5 (live check B5, item 2): the site composer and header are drawn over the chat', () => {
    // Stands in for the browser's hit test: a y at or past composerTop is the composer, a y above headerBottom the header.
    let composerTop = Infinity;
    let headerBottom = -Infinity;
    const at = (x: number, y: number) => {
      void x;
      if (y >= composerTop) return [doc.getElementById('box')!, doc.getElementById('composer')!];
      if (y < headerBottom) return [doc.getElementById('composer')!]; // any element outside the conversation
      return [doc.getElementById('chat')!, doc.getElementById('conversation')!, doc.body];
    };
    const stub = () => {
      (doc as unknown as { elementsFromPoint: unknown }).elementsFromPoint = (x: number, y: number) => at(x, y);
    };
    const unstub = () => {
      composerTop = Infinity;
      headerBottom = -Infinity;
      delete (doc as unknown as { elementsFromPoint?: unknown }).elementsFromPoint;
    };
    const overlap = () => {
      const t = parseFloat(top());
      return Math.max(0, t + 28 - composerTop);
    };

    it('(a) words behind the composer: hidden', () => {
      reset();
      stub();
      composerTop = 555;
      fake.container = doc.getElementById('chat')!;
      fake.at = { top: 567, bottom: 587, left: 300, right: 500 };
      button.show(sel(), 'light');
      expect(visible()).toBe(false);
      unstub();
    });

    it('(b) words under the header: hidden', () => {
      reset();
      stub();
      headerBottom = 45;
      fake.container = doc.getElementById('chat')!;
      fake.at = { top: 3, bottom: 23, left: 300, right: 500 };
      button.show(sel(), 'light');
      expect(visible()).toBe(false);
      unstub();
    });

    it('(c) just above the composer with a chip above: never on the composer', () => {
      reset();
      stub();
      composerTop = 526;
      fake.container = doc.getElementById('chat')!;
      fake.at = { top: 496, bottom: 516, left: 300, right: 500 };
      chipRects = [{ left: 300, top: 458, right: 420, bottom: 492 }];
      button.show(sel(), 'light');
      // Below is on the composer, above on the chip: right of the chip, in the row above the words.
      expect(visible()).toBe(true);
      expect([top(), left()]).toEqual(['462px', '424px']);
      expect(overlap()).toBe(0);
      unstub();
    });

    it('(d) an ordinary selection mid-chat is placed as before', () => {
      reset();
      stub();
      composerTop = 555;
      headerBottom = 45;
      fake.container = doc.getElementById('chat')!;
      button.show(sel(), 'light');
      expect([top(), left()]).toEqual(['226px', '300px']);
      unstub();
    });

    it('(e) two lines visible, one behind the composer: placed against the visible lines', () => {
      reset();
      stub();
      composerTop = 540;
      fake.container = doc.getElementById('chat')!;
      fake.lines = [
        { top: 500, bottom: 520, left: 300, right: 600 },
        { top: 520, bottom: 538, left: 100, right: 600 },
        { top: 542, bottom: 560, left: 100, right: 400 },
      ];
      fake.at = { top: 500, bottom: 560, left: 100, right: 600 };
      button.show(sel(), 'light');
      // The covered third line does not count: no spot below it, and none on the composer.
      expect(visible()).toBe(true);
      expect(overlap()).toBe(0);
      expect(parseFloat(top())).toBeLessThan(500);
      unstub();
    });

    it('round 6: the hidden last line does not decide where the button goes beside the words (box and last line follow the visible lines)', () => {
      reset();
      stub();
      composerTop = 524;
      fake.container = doc.getElementById('chat')!;
      fake.lines = [
        { top: 480, bottom: 500, left: 300, right: 400 },
        { top: 520, bottom: 540, left: 300, right: 500 }, // behind the composer
      ];
      fake.at = { top: 480, bottom: 540, left: 300, right: 500 };
      // A chip wide enough to block the rows above and below it: only the spot beside the visible last line is left.
      chipRects = [{ left: 20, top: 420, right: 1190, bottom: 470 }];
      button.show(sel(), 'light');
      expect(visible()).toBe(true);
      expect([top(), left()]).toEqual(['476px', '406px']);
      unstub();
    });

    it('round 6: a sticky composer INSIDE the conversation covers the words, and the spot above is taken', () => {
      reset();
      stub();
      const g = globalThis as unknown as { getComputedStyle?: unknown };
      g.getComputedStyle = (el: Element) => ({ position: el.id === 'bar' ? 'sticky' : 'static' });
      // The bar is inside #conversation: the root test alone sees it as the conversation.
      (doc as unknown as { elementsFromPoint: unknown }).elementsFromPoint = (_x: number, y: number) =>
        y >= 540 ? [doc.getElementById('field')!, doc.getElementById('bar')!, doc.getElementById('conversation')!] : at(0, y);
      fake.container = doc.getElementById('chat')!.firstChild!;
      fake.at = { top: 560, bottom: 580, left: 300, right: 500 };
      button.show(sel(), 'light');
      expect(visible()).toBe(false); // the words are under the bar
      fake.at = { top: 508, bottom: 528, left: 300, right: 500 };
      button.show(sel(), 'light');
      expect(visible()).toBe(true);
      expect(top()).toBe(`${508 - 6 - 28}px`); // below would be on the bar (y 534+)
      delete g.getComputedStyle;
      unstub();
    });

    it('round 6: with no usable root the container is the OUTERMOST scroller holding the selection (a code block inside it does not make the page around it covered)', () => {
      reset();
      stub();
      rootOverride = null;
      const outer = doc.createElement('div'); // the chat scroller
      const code = doc.createElement('div'); // a scrolling code block
      const p = doc.createElement('p');
      p.textContent = 'code line';
      code.append(p);
      outer.append(code);
      doc.body.append(outer);
      const box = (h: number, top: number) => ({ top, bottom: top + h, left: 0, right: 800, width: 800, height: h });
      Object.defineProperties(outer, {
        scrollHeight: { value: 3000 },
        clientHeight: { value: 600 },
        clientTop: { value: 0 },
        getBoundingClientRect: { value: () => box(600, 0) },
      });
      Object.defineProperties(code, {
        scrollHeight: { value: 900 },
        clientHeight: { value: 200 },
        clientTop: { value: 0 },
        getBoundingClientRect: { value: () => box(200, 150) },
      });
      const g = globalThis as unknown as Record<string, unknown>;
      const before = g.getComputedStyle;
      g.getComputedStyle = (e: Element) => ({
        overflowY: e === (outer as unknown as Element) || e === (code as unknown as Element) ? 'auto' : 'visible',
        position: 'static',
      });
      // Every point shows a bar that is inside the chat scroller but outside the code block.
      (doc as unknown as { elementsFromPoint: unknown }).elementsFromPoint = () => [doc.getElementById('bar')!, outer];
      try {
        outer.append(doc.getElementById('bar')!);
        fake.container = p.firstChild;
        fake.at = { top: 200, bottom: 220, left: 300, right: 500 };
        button.show(sel(), 'light');
        expect(visible()).toBe(true); // innermost-scroller container (the code block) would call the bar covered
        expect(top()).toBe('226px');
        expect(button.diagnose()!.root.source).toBe('scroller fallback');
      } finally {
        g.getComputedStyle = before;
        doc.getElementById('conversation')!.append(doc.getElementById('bar')!);
        outer.remove();
        rootOverride = undefined;
        unstub();
      }
    });

    it('__glossCoverage data: tag names and attribute names, never page text', () => {
      reset();
      stub();
      const secret = 'SECRET PAGE TEXT';
      doc.getElementById('box')!.setAttribute('data-note', secret);
      doc.getElementById('box')!.textContent = secret;
      composerTop = 555;
      fake.container = doc.getElementById('chat')!;
      fake.at = { top: 567, bottom: 587, left: 300, right: 500 };
      button.show(sel(), 'light');
      const report = button.diagnose();
      expect(report).not.toBeNull();
      expect(report!.chosen).toBe('hidden');
      expect(report!.root.source).toBe('transcript root');
      expect(report!.lines[0]!.hidden).toBe(true);
      expect(report!.lines[0]!.samples[0]!.top).toMatchObject({ tag: 'textarea' });
      const text = JSON.stringify(report);
      expect(text).not.toContain(secret);
      expect(text).toContain('data-note'); // names are fine
      doc.getElementById('box')!.removeAttribute('data-note');
      doc.getElementById('box')!.textContent = '';
      unstub();
    });

    it('a lookup that is missing (no elementsFromPoint) behaves as before', () => {
      reset();
      unstub();
      fake.container = doc.getElementById('chat')!;
      button.show(sel(), 'light');
      expect([top(), left()]).toEqual(['226px', '300px']);
    });

    it('its own host on top of a point is ignored, and a follow-up on scroll re-asks', () => {
      reset();
      stub();
      fake.container = doc.getElementById('chat')!;
      button.show(sel(), 'light');
      expect(visible()).toBe(true);
      composerTop = 205; // the composer slides over the words
      scroll();
      runFrames();
      expect(visible()).toBe(false);
      unstub();
    });
  });

  it('a resize or zoom places it again (V12-B6)', () => {
    reset();
    button.show(sel(), 'light');
    // A zoom from 100 % to 200 %: the selection is now somewhere else in CSS px.
    fake.at = { top: 400, bottom: 440, left: 150, right: 350 };
    resize();
    runFrames();
    expect([top(), left()]).toEqual(['446px', '150px']);
  });

  it('Escape hides it for good: a scroll or a mutation afterwards does not bring it back', () => {
    reset();
    button.show(sel(), 'light');
    key(doc.body, { key: 'Escape' });
    expect(visible()).toBe(false);
    expect(connected()).toHaveLength(0);
    scroll();
    runFrames();
    expect(visible()).toBe(false);
    // The next show (a selection change or a reshow) brings it back.
    button.show(sel(), 'light');
    expect(visible()).toBe(true);
  });
});

describe('a chip that arrives late does not make the button jump (round P, live re-test item 2)', () => {
  const el = () => container.querySelector('.explain-button') as HTMLElement;
  const spot = () => [el().style.left, el().style.top];
  const scroll = () => doc.dispatchEvent(new (win.Event as unknown as typeof Event)('scroll'));
  /** ChatGPT's chip, as measured: 170 × 30, 38 px above the first line's top, or the same under the last line. */
  const predict = (s: { firstLine: { left: number; top: number }; lastLine: { bottom: number } }) => [
    { left: s.firstLine.left, top: s.firstLine.top - 38, right: s.firstLine.left + 170, bottom: s.firstLine.top - 8 },
    { left: s.firstLine.left, top: s.lastLine.bottom + 8, right: s.firstLine.left + 170, bottom: s.lastLine.bottom + 38 },
  ];
  const reset = (late: boolean) => {
    button.hide();
    frames = [];
    chipRects = [];
    fake.at = { top: 200, bottom: 220, left: 300, right: 500 };
    fake.collapsed = false;
    fake.container = { isConnected: true };
    fake.lines = null;
    if (late) buttonOptions.predictChips = predict;
    else delete buttonOptions.predictChips;
  };
  const mutate = () => {
    connected()[0]!.callback();
    runFrames();
  };

  it('first placed beside the end of the row (a site that says its chip comes late)', () => {
    reset(true);
    button.show(sel(), 'light');
    expect(spot()).toEqual(['506px', '196px']);
  });

  it('a chip added above at the measured offset, a second later: the button does not move', () => {
    reset(true);
    button.show(sel(), 'light');
    const before = spot();
    chipRects = [{ left: 300, top: 162, right: 470, bottom: 192 }];
    mutate();
    expect(spot()).toEqual(before);
    expect(visible()).toBe(true);
  });

  it('the same with the chip below the selection', () => {
    reset(true);
    button.show(sel(), 'light');
    const before = spot();
    chipRects = [{ left: 300, top: 228, right: 470, bottom: 258 }];
    mutate();
    expect(spot()).toEqual(before);
  });

  it('a three-line selection: beside the end of its last line, and a late chip leaves it', () => {
    reset(true);
    fake.lines = [
      { top: 200, bottom: 220, left: 300, right: 600 },
      { top: 220, bottom: 240, left: 100, right: 400 },
      { top: 240, bottom: 260, left: 100, right: 420 },
    ];
    fake.at = { top: 200, bottom: 260, left: 100, right: 600 };
    button.show(sel(), 'light');
    expect(spot()).toEqual(['426px', '236px']);
    chipRects = [{ left: 300, top: 162, right: 470, bottom: 192 }];
    mutate();
    expect(spot()).toEqual(['426px', '236px']);
  });

  it('on a scroll the button follows the selection (not a jump)', () => {
    reset(true);
    button.show(sel(), 'light');
    fake.at = { top: 100, bottom: 120, left: 300, right: 500 };
    scroll();
    runFrames();
    expect(spot()).toEqual(['506px', '96px']);
  });

  it('when a chip lands on the button\'s own spot, it moves off it', () => {
    reset(true);
    button.show(sel(), 'light');
    chipRects = [{ left: 500, top: 190, right: 640, bottom: 230 }];
    mutate();
    expect(spot()).not.toEqual(['506px', '196px']);
    expect(visible()).toBe(true);
  });

  it('on any site: a spot that is still free is kept when something unrelated changes, and when a chip leaves', () => {
    reset(false);
    chipRects = [{ left: 300, top: 228, right: 520, bottom: 276 }];
    button.show(sel(), 'light');
    expect(spot()).toEqual(['300px', '166px']); // above the start: today's spot was on the chip
    mutate(); // an unrelated page change
    expect(spot()).toEqual(['300px', '166px']);
    chipRects = []; // the chip goes: today's spot is free again, but the button stays where it is
    mutate();
    expect(spot()).toEqual(['300px', '166px']);
  });

  it('a new selection starts afresh (nothing is kept from the last one)', () => {
    reset(false);
    chipRects = [{ left: 300, top: 228, right: 520, bottom: 276 }];
    button.show(sel(), 'light');
    chipRects = [];
    button.show(sel(), 'light');
    expect(spot()).toEqual(['300px', '226px']);
  });

  it('claude.ai and the Gemini app (no prediction): placed as before', () => {
    reset(false);
    button.show(sel(), 'light');
    expect(spot()).toEqual(['300px', '226px']);
  });
});
