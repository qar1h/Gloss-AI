// The popup in a linkedom DOM. WXT's createShadowRootUi is an auto-import with no test build, so it
// is stubbed with a plain container; everything else is the real popup. linkedom has no layout and
// no KeyboardEvent: events are plain Events with `key` set, and the window size is set by hand.

import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { parseHTML } from 'linkedom';
import type { PopupHandle, PopupHandlers } from './popup';

let popup: PopupHandle;
let container: HTMLElement;
let doc: Document;
let win: Record<string, unknown>;
/** The CSS the popup handed to createShadowRootUi. */
let popupCss = '';

const rect = { top: 10, bottom: 20, left: 10, right: 50, width: 40, height: 10 } as DOMRect;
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
  popup = await createPopup({} as never);
});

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

/** An open popup whose first explanation has finished. */
function explained(text = 'The original explanation.'): void {
  popup.open(rect, handlers(), view());
  popup.appendChunk(text);
  popup.markDone();
  popup.setComposer({ visible: true, canSend: true });
}

describe('popup — Simpler (v9 behaviour on the latest answer)', () => {
  it('a failed press restores the explanation and shows the error right above it, scrolled to it', () => {
    explained();
    thread().scrollTop = 300; // the reader had scrolled down a long explanation

    popup.beginRegenerate('Explain · simpler');
    popup.appendChunk('Half of a new');
    popup.failRegenerate('quota exceeded');

    const first = thread().firstElementChild as HTMLElement;
    expect(first.className).toBe('popup-error');
    expect(first.textContent).toBe("Couldn't simplify: quota exceeded");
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
    popup.failFollowUp('quota exceeded', 'why?');
    expect(container.querySelector('.popup-question')).toBeNull();
    expect(answers()).toHaveLength(1);
    expect(thread().lastElementChild!.textContent).toBe("Couldn't answer: quota exceeded");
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
    popup.failFollowUp('quota exceeded', 'why?');
    expect(input().value).toBe('a new draft');
  });

  it('a new follow-up clears an earlier error line', () => {
    explained();
    popup.beginFollowUp('q1');
    popup.failFollowUp('quota exceeded', 'q1');
    popup.beginFollowUp('q1');
    expect(container.querySelector('.popup-error')).toBeNull();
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

  it('Escape in the box closes the popup', () => {
    explained();
    fire(input(), 'keydown', { key: 'Escape' });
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

    popup.setComposer({ visible: true, canSend: false });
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
    popup.open(rect, { onClose: () => undefined }, view());
    popup.setComposer({ visible: true, canSend: true });
    expect((container.querySelector('.popup-composer') as HTMLElement).hidden).toBe(true);
  });
});

describe('popup — placement', () => {
  it('opening near the bottom of the screen places it above the highlight', () => {
    popup.open({ top: 740, bottom: 760, left: 50, right: 90, width: 40, height: 20 } as DOMRect, handlers(), view());
    expect(popupEl().style.bottom).toBe('66px');
    expect(popupEl().style.top).toBe('');
    expect(popupEl().style.maxHeight).toBe('600px');
  });

  it('opening with room below places it below', () => {
    popup.open(rect, handlers(), view());
    expect(popupEl().style.top).toBe('26px');
    expect(popupEl().style.bottom).toBe('');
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
    popup.open(rect, handlers(), view('dark'));
    expect(popupEl().getAttribute('data-theme')).toBe('dark');
    popup.open(rect, handlers(), view('light'));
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
    popup.open(rect, handlers(), view());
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
    popup.open(rect, handlers(), view());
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
    popup.setComposer({ visible: true, canSend: true });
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
    popup.failRegenerate('quota exceeded');
    expect(caret()).toBeNull();

    expect(rule('.popup-caret')).toMatch(/width:\s*2px/);
    expect(rule('.popup-caret')).toMatch(/animation:/);
  });

  it('the quote is the selection text, cut by CSS, set as text', () => {
    const selected = '<b>a</b> process called\nrefraction';
    popup.open(rect, handlers(), view('light', selected));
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
    expect(quoteEl().nextElementSibling).toBe(thread());
    // Still there once finished, and through a thread.
    popup.markDone();
    popup.beginFollowUp('why?');
    expect(quoteEl().hidden).toBe(false);
    // A new open shows the new selection.
    popup.open(rect, handlers(), view('light', 'another'));
    popup.appendChunk('x');
    expect(quoteEl().textContent).toBe('another');
  });

  it('the quote is absent while loading, on errors and on first run', () => {
    popup.open(rect, handlers(), view());
    expect(quoteEl().hidden).toBe(true); // loading
    popup.showError('Could not prepare the explanation: index unreadable');
    expect(quoteEl().hidden).toBe(true);

    // A first explanation that failed after it began streaming: the error replaces it, so does the quote.
    popup.open(rect, handlers(), view());
    popup.appendChunk('Half');
    popup.showError('the connection closed');
    expect(quoteEl().hidden).toBe(true);

    // The first run today (no key yet): the call fails before any text, through showError, as does an
    // unreadable selection (index.ts). The first-run card itself is Task 7's.
    popup.open(rect, { onClose: () => undefined }, view());
    popup.showError('Add your Gemini API key on the options page.');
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
    popup.failRegenerate('quota exceeded');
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

    // Grey text, not a banner; one line, cut with ….
    expect(rule('.popup-context-text')).toMatch(/color:\s*var\(--gl-muted\)/);
    expect(rule('.popup-context-text')).toMatch(/text-overflow:\s*ellipsis/);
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
      popup.open(rect, handlers(), view());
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
    expect(popupCss).toMatch(/\.popup-input:placeholder-shown \+ \.popup-send\s*\{[^}]*opacity/);
    // The hover look is a slight background tint.
    expect(popupCss).toMatch(/\.popup-simpler:hover[^{]*\{[^}]*background:\s*var\(--gl-surface-2\)/);

    // The header: the Gloss mark (decorative), "Explain", the badge, Simplify, ×. No grip yet (Task 9).
    const header = container.querySelector('.popup-header') as HTMLElement;
    const mark = header.querySelector('svg') as SVGElement;
    expect(mark.getAttribute('aria-hidden')).toBe('true');
    expect(mark.getAttribute('focusable')).toBe('false');
    expect(header.querySelector('.popup-grip')).toBeNull();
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
