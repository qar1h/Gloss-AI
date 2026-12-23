// The Shadow DOM popup: renders the streamed explanation as markdown, shows loading
// and error states, and closes on Escape or an outside click. Never touches the main
// chat page. Markdown is always sanitized (DOMPurify) before it touches innerHTML.
// The "Simpler" button (v9) lives in the header; what it shows is decided by threadState.ts.
//
// v10: the popup holds a thread. Header (title, Simpler, ×) / a scrolling thread (the explanation,
// then each follow-up's question and answer) / a footer (the context note, the text box). Answers
// are only ever streamed into the LATEST answer element. Once the user has typed in the box or
// asked a follow-up, an outside click no longer closes the popup (losing a thread to a stray click
// is the worst failure v10 could have), nor does an Escape meant for the page; × and an Escape in
// the popup always do. Keys, input, clipboard and drop events in the box stop there, so the chat
// page's own shortcuts, paste handler and drop zone never see them.
//
// v12 (plan section 12): header (the Gloss mark, "Explain", the level badge, Simplify, ×) / the quote
// line (what was selected, one line, from the first words of the answer on; never while loading or
// on an error) / the thread (3 placeholder lines while loading, a caret while text streams) / the
// footer (a short context line whose ⓘ shows the full v5/v10 note, footerLine.ts; the text box).
// Every colour is a `var(--gl-*)` from theme.ts (CSS in popupStyle.ts); `open` sets `data-theme`.
// Model output goes through marked + DOMPurify; every other string goes in with textContent.
//
// v12 Task 5: the popup fades in and out (`.closing` stays on for the 100 ms fade; the session is told
// at once). It is a dialog named "Explanation"; the thread is a polite live region, busy while an
// answer is on its way, so a screen reader reads each answer once it is whole. Opening takes no focus
// (the reader stays in the chat); a click inside moves focus in, and closing then gives it back to the
// page element that had it. The thread's box shows a fade at an edge with more beyond it.
//
// Scrolling (batch A fix, item 4; was "follow the end"): a new item (a fresh answer, a Simplify's
// rewrite, a follow-up's question and answer) starts at its top. When it no longer fits in the view,
// the view scrolls once so the item's start (the answer's first line; for a follow-up, its question) is
// at the top, and stays there: text landing below brings up "↓ New". Clicking it, or the reader
// scrolling to the bottom, turns following ("pinned") on for the rest of that answer. When the answer
// finishes, the pill goes and the bottom fade says there is more. An item that fits scrolls nothing.
// Every scroll is instant (scrollTop, never smooth). Pinned changes only by the user's own scrolling,
// so a size change (the text box appearing under a finished answer) does not unpin it; a scroll the
// browser makes itself (a shorter answer clamping the position) is not taken for the reader's.
//
// v12 Task 6 (plan section 11): the follow-up box is hidden until asked for. What the footer shows
// beside the context line (nothing, the "Ask a follow-up" pill, or the box) is
// threadState.composerView(thread, { boxOpened, sentAny }), where the two flags are this popup's own:
// the pill (a click, Enter or Space on it, or "/" while focus is in the popup) opens the box, focused;
// an Escape or a click elsewhere in the popup closes it again while it is empty and nothing was sent
// from it, and an Escape then puts focus back on the pill. A box with text keeps it (Escape does
// nothing there). Once a question was sent the box stays, and an Escape in it while empty closes the
// popup (conflict 8). The Send arrow is faded (disabled) while the box is empty (conflict 4). Opening
// an empty box does not make the popup sticky: only typing or a sent question does (v10).
//
// v12 Task 7 (plan sections 5 and 8): errors are grey banners (Surface 2, a warning icon, the sentence
// in bold, at most one filled Strong button), one at a time: a failed first explanation's at the top of
// the body, alone (no quote, no footer; picture 08); a failed Simplify's right above the answer it was
// about; a failed follow-up's at the end of the thread. The last two are scrolled to. Try again
// (beginRetry) reuses this popup, so the box and its draft are kept (M2). With no API key the body is
// the first-run card (picture 09). Banners and the card sit in the thread, the polite live region, and
// go in with the region not busy, so each is announced once (no role="alert", which would announce it
// a second time). Their sentences and labels go in with textContent.
//
// v12 Task 8 (plan section 1): where it opens is placement.ts's, from the anchor read at the click
// (PopupAnchorSource) and the window's client size (no scrollbar). The chrome is measured at open, as
// it is then (loading, the follow-up box hidden), with the quote line's room kept although it only
// shows from the first words, so those never move the popup. It is placed again on a window resize and
// a visualViewport resize (zoom, pinch), at most once per frame, from the anchor read again (the
// highlight's screen rect changes with the zoom); since Task 10 a range that can't be read again is off
// screen (following decides, below). When the chrome grows past what the placement left the thread
// (the box opening, the full context opening, the footer coming back), it is placed again with the chrome as it is then, so the footer is never
// clipped. The opened full context text is capped against the popup's height, so the thread keeps
// MIN_THREAD_HEIGHT (Task 4 review M3). Both re-places go through placeAgain, the one place Task 9's
// "moved" and Task 10's scroll following gate.
//
// v12 Task 9 (plan section 10; drag.ts): the whole header drags the popup (a six-dot grip at its left
// is the hint); a press on a header button (Simplify, ×) never does, and a press becomes a drag only
// after 4 px. The press is cancelled (no text selection; the page's selection is untouched, checked in
// Chrome) and the header captures the pointer; the click that ends a drag is swallowed, so it does not
// count as a click elsewhere in the popup. Arrow keys on the grip move it 16 px. Dragged or moved by
// keys, the popup is MOVED: it stays where it was put, whole inside the window (clamped on every
// re-place), and counts as kept (conflict 11: outside clicks and page Escapes do not close it). Its
// height is held so it never grows past the window's bottom edge: its box is never under the popup's
// minimum height (chrome + MIN_THREAD_HEIGHT), so the footer is never clipped. A double-click on the
// header, or Enter on the grip, snaps it back next to its highlight (the D1 rules, placed again from
// the anchor read again), so it follows again; with reduce-motion at once.
// The bottom-right corner resizes it: 280 × 200 up to the window minus 8 px margins. A resize alone
// neither moves it nor keeps it (conflict 12). The size is REMEMBERED (conflict 12 as changed by the user
// 2026-12-19): saved once when a resize ends (pointerup), never during the drag, through `sizeMemory`
// (index.ts keeps `local:popupSize`), and read at every open. Its width is the popup's width; its height
// is the popup's MAXIMUM height (a short answer stays short; a longer one grows to it, then the thread
// scrolls). Only an axis the reader dragged 4 px or more is saved; the other keeps its saved value (or
// the default), and a size that is not usable is never saved (fix round 1, I1 and M2). While the corner
// is dragged the box follows the pointer exactly (its top left stays, its height fixed); on release the
// dragged height becomes this popup's maximum at once (fix round 1, M1). Every re-place of a popup that
// is not moved puts it by its highlight (the D1 rules) at that size, clamped to this window for this
// open only (the saved size is never changed by a clamp), its height grown to chrome + MIN_THREAD_HEIGHT
// where it is less, so the footer is never clipped. A snap back keeps the size. A double-click on the
// corner puts the default size back and clears the remembered one (ignored while a resize is in
// progress, and just after one ends, so the click ending a resize plus a quick click is not a reset).
// A sheet (below 480 px) has no grip, no drag, no resize, and its own size: it ignores the remembered
// size and keeps it for later. A moved popup in a window narrowed under 480 px is shown as the sheet
// and comes back where it was when the window widens. Positions are never remembered.
//
// v12 Task 10 (plan section 4; D3 A; follow.ts, anchor.ts): the popup follows its highlight when the
// page scrolls. One capture, passive `scroll` listener on `document` while it is open hears every
// element's scroll, scrollers added later included, so no scroller is ever kept; a scroll inside our own
// popup never reaches it (checked in Chrome, step 1) and is filtered on the host as well. Each frame with
// a scroll reads the anchor again (the kept range, re-anchored by its text after a re-render) and does
// what section 4's table says (followAnchor): a fresh popup follows, keeping its side (no lag: the
// placement runs in the same frame as the scroll), and closes the normal way once its highlight is off
// screen or can't be found again; a kept one follows, and docks to the window edge its highlight went off
// (at its size, horizontally where it was) until the highlight comes back; a moved one stays put; the
// sheet stays docked. Moves under 2 px are not followed (they add up). A resize or zoom goes through the
// same table (the D1 rules afresh, no side kept), so a highlight off screen is never placed for. Once
// moved, a popup stays kept after a snap back (ruling): a snap back or a scroll never closes it.
// Fix round 1: a kept popup whose highlight can't be found docks by where it was last seen (M2); nothing
// is re-placed while a press on the header or the corner is in progress, and what came meanwhile is
// applied once it ends (M4); a resize or zoom asks the anchor to look again at once (I1).

import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { FOLLOW_UP_MAX_CHARS } from '@/context/limits';
import { FIRST_RUN } from '../errorCopy';
import { composerView, type ComposerView, type SimplerButtonView, type ThreadState } from '../threadState';
import type { FooterLine } from './footerLine';
import { glossMark } from './mark';
import {
  DRAG_THRESHOLD,
  EDGE_MARGIN,
  canDrag,
  clampToViewport,
  isDrag,
  keyStep,
  moveBox,
  resizeBox,
  resolvePopupSize,
  type PopupSize,
} from './drag';
import {
  ANCHOR_GAP,
  MAX_HEIGHT,
  MIN_THREAD_HEIGHT,
  POPUP_WIDTH,
  SHEET_WIDTH,
  VIEWPORT_MARGIN,
  heightLimits,
  placePopup,
  placedWidth,
  popupWidth,
  viewportSize,
  type Placement,
  type PlacementMode,
  type PopupAnchor,
  type PopupChrome,
  type Rect,
} from './placement';
import { followAnchor, type FollowAction } from './follow';
import { REANCHOR_RETRY_MS } from './anchor';
import { POPUP_STYLE } from './popupStyle';
import { themeCss, type ThemeName } from './theme';
import { GUARD_HANDBACK_EVENT, POPUP_HOST_TAG, isTypingKey } from '../pageKeyGuard';

const THINKING = '<p class="popup-loading">Thinking…</p>';
const READING_THE_CHAT = 'Reading the chat…';
/** The ⓘ button's accessible name and tooltip; with "+N more" the count is added. */
const INFO_NAME = 'Show full context';
/** The context line's name while it is a Tab stop (it scrolls, fitFooter). */
const CONTEXT_NAME = 'Context';
const SKELETON_LINES = 3;
const SVG_NS = 'http://www.w3.org/2000/svg';
/** How long `.closing` stays on: the close fade (popupStyle.ts). */
const CLOSE_MS = 100;
/** "At the bottom" allows this much, for fractional scroll positions at browser zoom. */
const AT_BOTTOM_SLACK = 8;
/** The thread's top padding (popupStyle.ts): an item scrolled to the top sits where the first one does. */
const ITEM_TOP_INSET = 16;
/**
 * The height of the thread's top fade (`.popup-body::before`, popupStyle.ts; a test keeps the two
 * equal). A banner's top edge scrolled to sit this far below the thread's top is clear of it.
 */
const TOP_FADE_PX = 24;
/** The popup's top and bottom borders (popupStyle.ts `.popup`, border-box): inside its max-height. */
const POPUP_BORDERS = 2;
/** The quote line's top margin (popupStyle.ts `.popup-quote`). */
const QUOTE_GAP = 16;
/** The gap between the footer's rows (popupStyle.ts `.popup-footer`). */
const FOOTER_GAP = 8;
/** The opened full context text's own cap (popupStyle.ts `.popup-context-full`): 4 lines. */
const CONTEXT_FULL_MAX = 'calc(4 * 1.45em)';
/** One line of it (13 px at 1.45): kept for it when the popup is placed with it open. */
const CONTEXT_FULL_LINE = Math.ceil(13 * 1.45);
/** The button that opens the follow-up box. */
const ASK_LABEL = 'Ask a follow-up';
/** Two lines of the context line (13 px × 1.4, popupStyle.ts): the least it is ever cut to (fitFooter). */
const CONTEXT_TWO_LINES = Math.round(2 * 13 * 1.4);
/** How long `.snapping` (the glide back to the highlight) stays on (popupStyle.ts; none with reduce-motion). */
const SNAP_MS = 150;
/**
 * How many trailing retries a kept popup makes for a highlight it cannot find, each wait twice the last
 * from REANCHOR_RETRY_MS (250 … 4000 ms, about 8 s in all), before it waits for a scroll, a resize or a
 * zoom (Task 15, M-d).
 */
const RETRIES = 5;
/** Elements the streaming caret is never put inside: void elements, and formulas and drawings (review M6). */
const NO_CARET_INSIDE = new Set(['BR', 'HR', 'IMG', 'INPUT', 'SVG', 'MATH']);
/** Formula containers by class (KaTeX, MathJax), should the sanitised output hold one. */
const NO_CARET_INSIDE_CLASSES = ['katex', 'katex-display', 'MathJax'];

/** Events in the text box that the chat page must never see (its shortcuts, its paste handler, its drop zone). */
const ISOLATED_INPUT_EVENTS = [
  'keyup',
  'keypress',
  'beforeinput',
  'input',
  'paste',
  'copy',
  'cut',
  'dragenter',
  'dragover',
  'dragleave',
  'drop',
] as const;

export interface PopupHandlers {
  onClose(): void;
  /** Without it the Simpler button is hidden (nothing to regenerate, e.g. an unreadable selection). */
  onSimpler?(): void;
  /** Without it there is no follow-up box (nor its Ask a follow-up button). */
  onAsk?(question: string): void;
}

/** What the popup shows besides the answer, read at click time. */
/** A banner's one button: its label, and what a click does. */
export interface BannerAction {
  label: string;
  run(): void;
}

/**
 * Where an error banner goes: `top` — the first explanation failed, the banner is the whole body;
 * `above-answer` — right above the latest answer (a failed Simplify); `thread-end` — after the last
 * turn (a failed follow-up). The last two are scrolled to.
 */
export type BannerPlace = 'top' | 'above-answer' | 'thread-end';

/** Where the popup opens (v12 Task 8): the anchor read at the click, and how to read it again. */
export interface PopupAnchorSource {
  anchor: PopupAnchor;
  /** Reads it again (a resize or zoom moves the highlight on screen); null keeps the last one. */
  /**
   * Reads it again (a scroll, a resize or a zoom moves the highlight on screen); null: it can't be placed
   * (off screen, Task 10). `force` (a resize or zoom): look again now, even if a re-anchor just failed.
   */
  reread?: (options?: { force?: boolean }) => PopupAnchor | null;
}

export interface PopupView {
  /** Read at every open (theme.ts), so the popup matches the site's current theme. */
  theme: ThemeName;
  /** The selection's own text, as the user saw it: the quote line (one line, cut with … by CSS). */
  quote: string;
}

export interface PopupHandle {
  open(anchor: PopupAnchorSource, handlers: PopupHandlers, view: PopupView): void;
  /** Open now (not closed, nor fading out). */
  isOpen(): boolean;
  /** Into the latest answer. */
  appendChunk(text: string): void;
  markDone(): void;
  /** An error: its sentence (text, never HTML) and at most one button, at `where`. Replaces an earlier banner. */
  showErrorBanner(sentence: string, action: BannerAction | null, where: BannerPlace): void;
  /**
   * Why this selection can't be explained (a site's explainBlockedReason): the body alone, in the info
   * style (the ⓘ icon, normal weight), not the warning banner, because nothing failed (batch A fix, item 7).
   */
  showInfo(sentence: string): void;
  /** The banner goes (a Try again pressed by an item: before its call is sent). */
  clearBanner(): void;
  /** No API key yet: the first-run card is the body (Open settings, and Get a free key linking to `keyUrl`). */
  showFirstRun(onOpenSettings: () => void, keyUrl: string): void;
  /** Try again after the first explanation failed: the banner goes, the loading lines come back; the box is kept. */
  beginRetry(): void;
  setSimplerButton(view: SimplerButtonView): void;
  /**
   * The thread's state: the footer shows what composerView(thread, this popup's own box flags) says
   * (nothing, the Ask a follow-up button, or the box), and whether the box may send.
   */
  setComposer(thread: ThreadState): void;
  /** The small badge beside "Explain" (SIMPLICITY_LEVELS[n].badge). Empty text hides it (level 0). */
  setLevelBadge(text: string): void;
  /**
   * Simpler is rewriting the latest answer: it stays, greyed, until the first chunk of the new one
   * replaces it and the badge becomes `badge`.
   */
  beginRegenerate(badge: string): void;
  /** The rewrite failed: the latest answer and badge come back (its banner follows, `above-answer`). */
  failRegenerate(): void;
  /**
   * A follow-up was sent: clears the box, appends the question and an answer showing "Thinking…".
   * With `retry` (Try again on a failed follow-up) the box is cleared only if it still holds exactly
   * that question; a draft the reader typed since is left alone.
   */
  beginFollowUp(question: string, options?: { retry?: boolean }): void;
  /** It failed: the turn is removed and the question goes back in an empty box (its banner follows, `thread-end`). */
  failFollowUp(question: string): void;
  /**
   * The context line under the thread (footerLine.ts): `short` on the line, "+N more" beside it when
   * `more` further warnings are behind its ⓘ, `full` behind the ⓘ. Both texts empty hide the line.
   */
  setFooter(line: Pick<FooterLine, 'short' | 'full'> & { more?: number }): void;
  /** The shadow host, so selections inside our own UI can be ignored. */
  hostElement(): HTMLElement | null;
  /**
   * The reader moved this popup (a drag, the arrow keys on the grip) and has not snapped it back: it
   * stays where it was put and counts as kept. A resize alone does not count (conflict 12). False again
   * at every open.
   */
  isMoved(): boolean;
  /**
   * `listener` is called each time an open popup becomes moved (once per move, not per pointer step;
   * again only after a snap back or a new open). For every popup this handle shows. Returns an unsubscribe.
   */
  onMoved(listener: () => void): () => void;
  /**
   * Back next to its highlight (the D1 rules, the anchor read again), following again: the move is
   * forgotten; the size set with the corner is kept (it is remembered, conflict 12).
   */
  snapBack(): void;
  /**
   * Carries out what following the highlight decided (follow.ts, Task 10): placed by it, closed (the
   * normal close: onClose runs, focus goes back), docked to a window edge at its size, or left as it is.
   * The popup calls it itself on a scroll, a resize or a zoom; nothing happens unless it is open.
   */
  reposition(action: FollowAction): void;
  close(): void;
}

/**
 * How the popup is shown now: a placement (placement.ts), where the reader moved it, or docked to a
 * window edge while its highlight is off screen (Task 10, a kept popup).
 */
type Shown = Omit<Placement, 'mode'> & { mode: PlacementMode | 'moved' | 'docked' };

/** The chrome as measured (measureChrome), for the placement and for fitting the footer into it. */
interface Measured {
  chrome: PopupChrome;
  top: number;
  /** The footer without the opened full text, its context line in full. */
  footerBase: number;
  fullShown: boolean;
}

/** A small stroked icon in `currentColor`, built with DOM calls. Decorative: its button carries the name. */
function icon(size: number, shapes: [string, Record<string, string>][]): SVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg') as SVGElement;
  for (const [name, value] of Object.entries({ viewBox: '0 0 16 16', width: String(size), height: String(size), fill: 'none' })) {
    svg.setAttribute(name, value);
  }
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const [tag, attributes] of shapes) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    svg.append(node);
  }
  return svg;
}

const STROKE = { stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round' };
const closeIcon = (): SVGElement => icon(14, [['path', { d: 'M3.5 3.5 L12.5 12.5 M12.5 3.5 L3.5 12.5', ...STROKE }]]);
/** A speech bubble: the Ask a follow-up pill's icon. */
const bubbleIcon = (): SVGElement =>
  icon(16, [
    [
      'path',
      {
        d: 'M4 3 H12 A2 2 0 0 1 14 5 V9.5 A2 2 0 0 1 12 11.5 H7.5 L4.5 14 V11.5 H4 A2 2 0 0 1 2 9.5 V5 A2 2 0 0 1 4 3 Z',
        ...STROKE,
        'stroke-width': '1.4',
        'stroke-linejoin': 'round',
      },
    ],
  ]);
/** An arrow pointing up: the Send button inside the box. */
const sendIcon = (): SVGElement =>
  icon(16, [['path', { d: 'M8 13 V3.5 M3.8 7.6 L8 3.4 L12.2 7.6', ...STROKE, 'stroke-width': '1.8', 'stroke-linejoin': 'round' }]]);
/** A warning triangle: the error banner's icon. */
const warningIcon = (): SVGElement =>
  icon(16, [
    ['path', { d: 'M8 2.3 L14.4 13.4 H1.6 Z', ...STROKE, 'stroke-width': '1.4', 'stroke-linejoin': 'round' }],
    ['path', { d: 'M8 6.4 V9.3', ...STROKE, 'stroke-width': '1.5' }],
    ['circle', { cx: '8', cy: '11.4', r: '0.85', fill: 'currentColor' }],
  ]);
/** Six dots, two columns of three: the grip's hint that the header moves the popup. */
const gripIcon = (): SVGElement =>
  icon(
    16,
    [5.5, 10.5].flatMap((cx) =>
      [3.5, 8, 12.5].map((cy): [string, Record<string, string>] => ['circle', { cx: String(cx), cy: String(cy), r: '1.3', fill: 'currentColor' }]),
    ),
  );
/** Two short diagonal strokes in the bottom-right corner: the resize handle. */
const resizeIcon = (): SVGElement => icon(14, [['path', { d: 'M13.5 7 L7 13.5 M13.5 10.5 L10.5 13.5', ...STROKE, 'stroke-width': '1.4' }]]);
const infoIcon = (): SVGElement =>
  icon(16, [
    ['circle', { cx: '8', cy: '8', r: '6.5', ...STROKE, 'stroke-width': '1.3' }],
    ['path', { d: 'M8 7.2 V11.2', ...STROKE, 'stroke-width': '1.4' }],
    ['circle', { cx: '8', cy: '4.9', r: '0.85', fill: 'currentColor' }],
  ]);

/** The caret goes at the very end of the text: inside the last non-empty element, after its words. */
function appendCaret(root: HTMLElement): void {
  let target: Element = root;
  for (;;) {
    let last = target.lastChild;
    while (last && last.nodeType === 3 && !(last.textContent ?? '').trim()) last = last.previousSibling;
    if (!last || last.nodeType !== 1) break;
    const el = last as Element;
    if (NO_CARET_INSIDE.has(el.tagName.toUpperCase()) || NO_CARET_INSIDE_CLASSES.some((c) => el.classList?.contains(c))) break;
    target = el;
  }
  const caret = document.createElement('span');
  caret.className = 'popup-caret';
  caret.setAttribute('aria-hidden', 'true');
  target.append(caret);
}

/** A layout number, or 0 where there is none (linkedom in tests). */
const num = (n: number | undefined): number => (typeof n === 'number' && Number.isFinite(n) ? n : 0);

/**
 * Where the size the reader sets with the corner is remembered (index.ts: `local:popupSize`, read once
 * and followed by a storage watch, so an open never waits for storage). Without it nothing is remembered.
 */
export interface PopupSizeMemory {
  /** The remembered size, read at every open; null is the default size. */
  remembered(): PopupSize | null;
  /** A resize ended (pointerup): its size, in whole CSS px. */
  save(size: PopupSize): void;
  /** A double-click on the corner: back to the default size. */
  clear(): void;
}

/** A double-click on the corner this soon after a resize ends is the resize's own click plus one: not a reset. */
const RESET_GUARD_MS = 600;

/** Scrolls that move the highlight less than this (CSS px) since it was placed are not followed (plan section 4). */
const SCROLL_SLACK = 2;

/** The highlight moved less than `slack` px on every edge between two reads. */
function movedUnder(a: PopupAnchor, b: PopupAnchor, slack: number): boolean {
  const r = a.rect;
  const s = b.rect;
  return Math.abs(r.top - s.top) < slack && Math.abs(r.bottom - s.bottom) < slack && Math.abs(r.left - s.left) < slack && Math.abs(r.right - s.right) < slack;
}

export async function createPopup(ctx: ContentScriptContext, sizeMemory?: PopupSizeMemory): Promise<PopupHandle> {
  let popupEl: HTMLDivElement | null = null;
  let headerEl: HTMLDivElement | null = null;
  let bodyEl: HTMLDivElement | null = null;
  let threadEl: HTMLDivElement | null = null;
  let newEl: HTMLButtonElement | null = null;
  let quoteEl: HTMLDivElement | null = null;
  let footerEl: HTMLDivElement | null = null;
  let footerRowEl: HTMLDivElement | null = null;
  let badgeEl: HTMLSpanElement | null = null;
  let contextEl: HTMLDivElement | null = null;
  let contextTextEl: HTMLSpanElement | null = null;
  let contextMoreEl: HTMLSpanElement | null = null;
  let infoEl: HTMLButtonElement | null = null;
  let contextFullEl: HTMLDivElement | null = null;
  let simplerEl: HTMLButtonElement | null = null;
  let askEl: HTMLButtonElement | null = null;
  let composerEl: HTMLDivElement | null = null;
  let inputEl: HTMLTextAreaElement | null = null;
  let sendEl: HTMLButtonElement | null = null;
  let hostEl: HTMLElement | null = null;

  /** The latest answer: the only element chunks are streamed into, and the one Simpler rewrites. */
  let answerEl: HTMLDivElement | null = null;
  let buffer = '';
  let handlers: PopupHandlers | null = null;
  /** The thread's state as last given (setComposer); null until then. */
  let thread: ThreadState | null = null;
  /** The box was opened from its button (or "/"), and not closed again. */
  let boxOpened = false;
  /** A follow-up was sent from this popup: the box stays for the rest of it. */
  let sentAny = false;
  let canSend = false;
  /** Once true, an outside click no longer closes the popup. */
  let sticky = false;
  /** The error banner shown, if any (one at a time). */
  let bannerEl: HTMLDivElement | null = null;
  /** The body is a first explanation's banner or the first-run card alone: no footer (pictures 08, 09). */
  let bodyOnly = false;
  /** The footer still says "Reading the chat…" (nothing was prepared yet). */
  let footerLoading = false;
  /** setFooter was called since open: the context line holds what the prompt was built from. */
  let footerSet = false;
  // While Simpler is in flight: what to restore if it fails, and the badge for its first chunk.
  let previous: { buffer: string; badge: string } | null = null;
  let pendingBadge: string | null = null;
  // While a follow-up is in flight: its elements, and the latest answer to go back to if it fails.
  let pendingTurn: { questionEl: HTMLElement; answerEl: HTMLDivElement; prevAnswerEl: HTMLDivElement | null; prevBuffer: string } | null =
    null;
  /** Following the end of the text: only after "↓ New" or the reader's own scroll to the bottom. */
  let pinned = true;
  /** Where the item now on its way starts (its answer, or a follow-up's question), until it is done. */
  let itemStart: HTMLElement | null = null;
  /** That item's start has not been brought to the top yet (it fit so far). */
  let anchorPending = false;
  /** Where our own last scroll put the thread, so its scroll event is not taken for the user's. */
  let ownScrollTop: number | null = null;
  /** Bumped by every close and open, so an old fade's end never hides a newer popup. */
  let closeToken = 0;
  /** The page element that had focus before a click moved it into the popup. */
  let returnFocus: HTMLElement | null = null;
  /** This popup's anchor: where it was read at the click, and how to read it again. */
  let anchorSource: PopupAnchorSource | null = null;
  /** The anchor last placed by (the click's, or a newer read). */
  let lastAnchor: PopupAnchor | null = null;
  /** Where it is now; null until it is placed at open. */
  let placement: Shown | null = null;
  /**
   * Where the reader put it (a drag, arrow keys); null while it is placed by its highlight. Cleared by a
   * snap back and at every open. A resize alone never sets it (conflict 12).
   */
  let moved: { left: number; top: number; width: number } | null = null;
  /**
   * The size set with the corner (conflict 12 as changed 2026-12-19): the remembered one, read at open,
   * or the one set in this popup. Its width is the popup's width, its height the popup's MAXIMUM height.
   * Kept through moves, snap backs and re-places; null is the default size. Clamps never change it.
   */
  let userSize: PopupSize | null = null;
  /**
   * The size last saved (read at open, or saved when a resize of this popup ended); null when none is.
   * An axis a resize did not drag keeps its value from here (fix round 1, I1).
   */
  let savedSize: PopupSize | null = null;
  /** When the last resize of this popup ended (Date.now()), for the corner's double-click guard. */
  let resizeEndedAt = Number.NEGATIVE_INFINITY;
  const movedListeners = new Set<() => void>();
  /** A press on the header (move) or the corner (resize), until it ends; `from` is set once it is a drag. */
  let press: { kind: 'move' | 'resize'; pointerId: number; x: number; y: number; el: HTMLElement; from: Rect | null } | null = null;
  /** A drag just ended: the click it ends with is not a click. */
  let swallowClick = false;
  let snapTimer: ReturnType<typeof setTimeout> | null = null;
  /** A re-place waiting for the next frame (a scroll, a resize or a zoom), so it runs at most once per frame. */
  let placeFrame: number | null = null;
  /** Why that frame places it again: a resize or zoom wins over a scroll (the D1 rules afresh). */
  let pendingReason: 'viewport' | 'scroll' | null = null;
  /** A re-place that came during a press on the header or the corner: run once the press ends (M4). */
  let deferredReason: 'viewport' | 'scroll' | null = null;
  /**
   * Fix round 2 (N1): a kept popup whose highlight could not be found is placed again once,
   * REANCHOR_RETRY_MS later, so a highlight back on screen with no scroll after it (the Gemini app
   * re-renders on send) is followed again. Re-armed only by another failure; cancelled on close and on
   * a success. A press in progress defers it (M4).
   *
   * Task 15 (M-d, Task 10 N3): a retry's own failure re-armed it at the same pace, so a highlight that
   * stayed lost meant every message was read 4 times a second for as long as the popup was open. Now
   * the wait doubles after each failed retry (250, 500, 1000, 2000, 4000 ms), and after RETRIES of them
   * it stops; a scroll, a resize or a zoom looks again and, on a failure, starts the retries afresh.
   */
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** How many retries in a row have run since the last failure that was not a retry's own. */
  let retriesRun = 0;
  /** True while a retry's own re-place runs (its failure continues the series instead of restarting it). */
  let inRetry = false;
  /** The window edge it is docked to while its highlight is off screen (a kept popup, Task 10); null when not. */
  let docked: 'top' | 'bottom' | null = null;
  /** How far the reader scrolled a context line that did not fit (fitFooter). */
  let lineScroll = 0;
  /** The side it was last placed on by its highlight: kept while it follows a scroll (spec: no flip). */
  let followSide: 'side' | 'below' | 'above' | null = null;
  /**
   * It was moved at some point since it opened (Task 10 ruling): it stays kept after a snap back, so a
   * scroll or an outside click never closes a popup the reader has handled.
   */
  let everMoved = false;
  /** The visualViewport listened to, kept so the same one is let go. */
  let listenedViewport: VisualViewport | null = null;

  function setBadge(text: string): void {
    if (!badgeEl) return;
    badgeEl.textContent = text;
    badgeEl.hidden = text === '';
  }

  function clearRegenerate(): void {
    previous = null;
    pendingBadge = null;
    answerEl?.classList.remove('stale');
  }

  function removeBanner(): void {
    bannerEl?.remove();
    bannerEl = null;
  }

  /**
   * Surface 2, at most one filled Strong button, all text. A failure (`warning`): the warning icon and
   * the sentence in bold. A reason it can't explain (`info`, batch A fix item 7): the ⓘ icon and the
   * sentence at normal weight, the spec's information style.
   */
  function makeBanner(sentence: string, action: BannerAction | null, tone: 'warning' | 'info' = 'warning'): HTMLDivElement {
    removeBanner();
    const el = document.createElement('div');
    el.className = tone === 'info' ? 'popup-banner popup-banner-info' : 'popup-banner';
    const warning = tone === 'info' ? infoIcon() : warningIcon();
    warning.classList.add('popup-banner-icon');
    const content = document.createElement('div');
    content.className = 'popup-banner-content';
    const text = document.createElement('p');
    text.className = 'popup-banner-text';
    text.textContent = sentence;
    content.append(text);
    if (action) {
      const actionButton = button('popup-button popup-strong popup-banner-action', action.label);
      actionButton.addEventListener('click', () => action.run());
      content.append(actionButton);
    }
    el.append(warning, content);
    bannerEl = el;
    return el;
  }

  /** The footer shows unless the body stands alone (a first explanation's banner, the first-run card). */
  function updateFooter(): void {
    if (footerEl) footerEl.hidden = bodyOnly;
    fitChrome(); // the footer coming back may need more room than the placement left
  }

  /** The body becomes `el` alone: no answer, no quote, no footer (a first explanation's banner, the first-run card). */
  function showAlone(el: HTMLElement): void {
    if (!threadEl) return;
    setBusy(false); // before the change, so it is announced once
    clearRegenerate();
    pendingTurn = null;
    threadEl.replaceChildren(el);
    answerEl = null;
    buffer = '';
    if (quoteEl) quoteEl.hidden = true;
    bodyOnly = true;
    footerLoading = false;
    updateFooter();
    setScrollTop(0);
    pinned = true;
    endItem();
    updateEdges();
  }

  /**
   * An element's layout height; 0 when it is hidden (or where there is no layout, linkedom). The layout
   * height (offsetHeight), not getBoundingClientRect: the popup is measured as it opens, while its open
   * animation scales it to 0.97, and a transform shrinks the bounding rect but not the layout (fix round 1, M1).
   */
  function heightOf(el: HTMLElement | null): number {
    if (!el || el.hidden) return 0;
    return num(el.offsetHeight);
  }

  /**
   * The quote line's height. While loading it is hidden, but it shows with the first words of every
   * answer (conflict 7), so its room is measured now (unhidden for the read, nothing is drawn between)
   * and those words never move the popup. None when the body stands alone (an error, the first run).
   */
  function quoteHeight(): number {
    if (!quoteEl || bodyOnly || !quoteEl.textContent) return 0;
    if (!quoteEl.hidden) return heightOf(quoteEl);
    quoteEl.hidden = false;
    const height = heightOf(quoteEl);
    quoteEl.hidden = true;
    return height;
  }

  /**
   * The chrome as it is now: above the thread the header, the quote line and the borders; below it the
   * footer. With the full context open the footer counts only one line of that text (M3): the rest of it
   * gives way to the thread (capContextFull). `width`: the width the popup is about to get, when it is being
   * placed: the footer wraps at narrow widths (P13), so its height is only right at that width.
   *
   * The context line is measured in full, whatever fitFooter did to it, so the result never depends on the
   * last one (no loop). What it takes beyond two lines on the button's row is `chrome.extra`, not part of
   * the minimum. Always followed by fitFooter, which holds the line to the placement again.
   */
  function measureChrome(width?: number): Measured {
    releaseLine();
    if (popupEl && width !== undefined) popupEl.style.width = `${width}px`;
    const quote = quoteHeight();
    const top = heightOf(headerEl) + (quote > 0 ? quote + QUOTE_GAP : 0) + POPUP_BORDERS;
    const footer = heightOf(footerEl);
    const fullShown = !!contextFullEl && !contextFullEl.hidden && footer > 0;
    const footerBase = fullShown ? Math.max(0, footer - heightOf(contextFullEl) - FOOTER_GAP) : footer;
    const chromeFooter = footerBase + (fullShown ? FOOTER_GAP + CONTEXT_FULL_LINE : 0);
    // The least the row can be: two lines beside the button (at the default width it never is more).
    const leastRow = Math.max(CONTEXT_TWO_LINES, heightOf(askEl), heightOf(infoEl));
    const extra = footer > 0 && contextEl && !contextEl.hidden ? Math.max(0, heightOf(footerRowEl) - leastRow) : 0;
    return { chrome: { header: top, footer: chromeFooter - extra, extra }, top, footerBase, fullShown };
  }

  /** The context line as it is with all the room it wants; its own scroll is kept for fitFooter. */
  function releaseLine(): void {
    if (!contextTextEl?.classList.contains('capped')) return;
    lineScroll = num(contextTextEl.scrollTop);
    contextTextEl.classList.remove('capped');
    contextTextEl.style.maxHeight = '';
    footerEl?.classList.remove('tight');
    askEl?.removeAttribute('title');
  }

  /**
   * The footer held to the placement, so the thread keeps MIN_THREAD_HEIGHT. A long context line gives way
   * first (P13, fix round 1): it is cut to what fits and scrolls; when not even two lines fit above the
   * button, it goes back beside the button (an icon there), two lines high (`tight`, popupStyle.ts). Never
   * under two lines. An overlay lies over the part of the page its highlight is in, so there the line is
   * always at its least. Then the opened full text (capContextFull).
   */
  function fitFooter(measured: Measured): void {
    let { footerBase } = measured;
    const extra = measured.chrome.extra ?? 0;
    if (placement && contextTextEl && extra > 0) {
      const over = Math.ceil(measured.chrome.header + measured.chrome.footer + extra + MIN_THREAD_HEIGHT - placement.maxHeight - 0.5);
      const overlay = placement.mode === 'overlay';
      if (over > 0 || overlay) {
        const line = heightOf(contextTextEl);
        const tight = overlay || line - over < CONTEXT_TWO_LINES;
        footerBase -= tight ? extra : over;
        footerEl?.classList.toggle('tight', tight);
        if (tight) askEl?.setAttribute('title', ASK_LABEL); // its words are not drawn there
        contextTextEl.classList.add('capped');
        contextTextEl.style.maxHeight = `${tight ? CONTEXT_TWO_LINES : line - over}px`;
        contextTextEl.scrollTop = lineScroll;
      }
    }
    nameScrollingLine();
    capContextFull({ ...measured, footerBase });
  }

  /**
   * Chromium makes a box that scrolls a Tab stop, so while the context line scrolls it has a role and a
   * name, and a tabindex of its own; otherwise none of them (G3 fix round 2, R2). Never taken away only to
   * be measured (releaseLine), which would drop the focus of a reader scrolling it by keys; when it stops
   * being a stop while it has focus, focus goes to the popup, not the page.
   */
  function nameScrollingLine(): void {
    if (!contextTextEl) return;
    const scrolls = contextTextEl.classList.contains('capped') && num(contextTextEl.scrollHeight) > num(contextTextEl.clientHeight);
    if (scrolls === contextTextEl.hasAttribute('tabindex')) return;
    if (scrolls) {
      contextTextEl.setAttribute('role', 'group');
      contextTextEl.setAttribute('aria-label', CONTEXT_NAME);
      contextTextEl.setAttribute('tabindex', '0');
      return;
    }
    const root = popupEl?.getRootNode() as (Node & Partial<DocumentOrShadowRoot>) | undefined;
    if (root?.activeElement === contextTextEl) popupEl?.focus({ preventScroll: true });
    for (const name of ['role', 'aria-label', 'tabindex']) contextTextEl.removeAttribute(name);
  }

  /** The height limits while the corner is dragged and let go. An overlay's line is always at its least (fitFooter, placePopup). */
  function resizeLimits(viewport: { width: number; height: number }, chrome: PopupChrome): ReturnType<typeof heightLimits> {
    return heightLimits(viewport, placement?.mode === 'overlay' ? { ...chrome, extra: 0 } : chrome);
  }

  /** The opened full context text is capped so the thread keeps MIN_THREAD_HEIGHT at the popup's max height (M3). */
  function capContextFull(measured: Measured): void {
    if (!contextFullEl) return;
    if (!measured.fullShown || !placement) {
      contextFullEl.style.maxHeight = '';
      return;
    }
    const room = placement.maxHeight - measured.top - measured.footerBase - FOOTER_GAP - MIN_THREAD_HEIGHT;
    contextFullEl.style.maxHeight = `min(${CONTEXT_FULL_MAX}, ${Math.max(0, Math.floor(room))}px)`;
  }

  /**
   * Places the popup by the last anchor, the window's client size and the chrome as measured now. `keep`:
   * the side it stays on while that side has the minimum (placePopup).
   */
  function place(keep: PlacementMode | null = null): void {
    if (!popupEl || !lastAnchor) return;
    const viewport = viewportSize(document, window);
    const measured = measureChrome(placedWidth(viewport.width, userSize));
    // At the size set with the corner (its height a maximum; the D1 rules, conflict 12); a sheet has its own.
    placement = placePopup(lastAnchor, viewport, measured.chrome, userSize, keep);
    placedByHighlight();
  }

  /** `placement` came from the highlight (placePopup): shown, its side remembered for following, not docked. */
  function placedByHighlight(): void {
    if (!placement) return;
    docked = null;
    const mode = placement.mode;
    followSide = mode === 'side' || mode === 'below' || mode === 'above' ? mode : null;
    show(placement, null);
    fitFooter(measureChrome());
  }

  /**
   * Docked to the `edge` of the window its highlight went off (a kept popup, Task 10): against that
   * edge, 8 px in, horizontally where it was, at its size (its width; its max height, never under the
   * chrome + MIN_THREAD_HEIGHT so the footer is never clipped, never past the window minus the margins).
   */
  function dock(edge: 'top' | 'bottom'): void {
    if (!popupEl || !placement) return;
    const m = VIEWPORT_MARGIN;
    const viewport = viewportSize(document, window);
    const width = Math.max(0, Math.min(userSize?.width ?? placement.width, viewport.width - 2 * m));
    const measured = measureChrome(width);
    const limits = heightLimits(viewport, measured.chrome);
    const room = Math.max(0, viewport.height - 2 * m);
    const left = Math.max(m, Math.min(placement.left, viewport.width - m - width));
    const cap = userSize ? Math.min(room, Math.max(userSize.height, limits.fullHeight)) : limits.cap;
    const maxHeight = Math.min(room, cap, Math.max(placement.maxHeight, limits.fullHeight));
    docked = edge;
    placement = { mode: 'docked', left, width, top: edge === 'top' ? m : null, bottom: edge === 'bottom' ? m : null, maxHeight };
    show(placement, null);
    fitFooter(measured);
  }

  /** What following decided (follow.ts): placed by the highlight, closed, docked, or left as it is. */
  function reposition(action: FollowAction): void {
    if (!popupEl?.classList.contains('visible')) return;
    switch (action.kind) {
      case 'place':
        placement = action.placement;
        placedByHighlight();
        return;
      case 'dock':
        dock(action.edge);
        return;
      case 'close':
        close();
        return;
      case 'stay':
        return;
    }
  }

  /**
   * Writes where it is shown. `height` is set only while the corner is being dragged (the box follows
   * the pointer exactly); otherwise the popup is content-sized up to its max height.
   */
  function show(at: Shown, height: number | null): void {
    if (!popupEl) return;
    popupEl.style.left = `${at.left}px`;
    popupEl.style.width = `${at.width}px`;
    popupEl.style.maxHeight = `${at.maxHeight}px`;
    popupEl.style.height = height === null ? '' : `${height}px`;
    popupEl.style.top = at.top === null ? '' : `${at.top}px`;
    popupEl.style.bottom = at.bottom === null ? '' : `${at.bottom}px`;
    popupEl.setAttribute('data-placement', at.mode);
  }

  /**
   * A moved popup where the reader put it, pulled back whole inside the window (8 px margins). Its box
   * is its layout height, never under the minimum height (chrome + MIN_THREAD_HEIGHT) nor over its cap
   * (the placement's, or the height set with the corner); its max height is what is left down to the
   * bottom margin, so content arriving later never takes it past the window's edge and the footer is
   * never clipped: the thread scrolls. Its width is the one set with the corner, if any. Clamps here
   * never change the size set with the corner.
   */
  function placeMoved(): void {
    if (!popupEl || !moved) return;
    const viewport = viewportSize(document, window);
    const wide = userSize?.width ?? moved.width;
    const measured = measureChrome(Math.max(0, Math.min(wide, viewport.width - 2 * EDGE_MARGIN)));
    const limits = heightLimits(viewport, measured.chrome);
    const room = Math.max(0, viewport.height - 2 * EDGE_MARGIN);
    const cap = userSize ? Math.min(room, Math.max(userSize.height, limits.fullHeight)) : limits.cap;
    const height = Math.min(cap, Math.max(num(popupEl.offsetHeight), limits.fullHeight));
    const box = clampToViewport({ left: moved.left, top: moved.top, right: moved.left + wide, bottom: moved.top + height }, viewport);
    const width = box.right - box.left;
    const maxHeight = Math.min(cap, viewport.height - EDGE_MARGIN - box.top);
    moved = { left: box.left, top: box.top, width };
    placement = { mode: 'moved', left: box.left, width, top: box.top, bottom: null, maxHeight };
    show(placement, null);
    fitFooter(measured);
  }

  /**
   * Places an open popup again: `scroll` (Task 10) and `viewport` (a resize or zoom) read the anchor
   * again first; `chrome` (the chrome outgrew the placement) keeps it. The one place re-placing is gated:
   * - a moved popup (Task 9) stays where the reader put it, only pulled back inside the window on a
   *   resize, and keeps its size (its thread gives way to a grown chrome); below 480 px it is shown as
   *   the sheet, and comes back where it was when the window widens;
   * - the sheet stays docked on a scroll; a resize or zoom places it again (the D1 rules, Task 8);
   * - otherwise following decides (follow.ts, section 4's table): placed by the highlight (keeping its
   *   side on a scroll; the D1 rules afresh on a resize or zoom), closed when it is fresh and the
   *   highlight is off screen or can't be found again (anchor.ts), docked to the edge when it is kept.
   *   A highlight that moved less than 2 px since it was placed is not followed (the moves add up).
   * - the chrome growing re-docks a docked popup, else places it by the last anchor, on the side it is on
   *   while that side has the minimum (G3 fix round 1, M1); `size` (the default size put back) by the D1
   *   rules afresh.
   * A popup that was only resized is not moved: it follows, at the size set with the corner (conflict 12).
   */
  function placeAgain(reason: 'viewport' | 'scroll' | 'chrome' | 'size'): void {
    if (!popupEl?.classList.contains('visible')) return;
    if (press && (reason === 'viewport' || reason === 'scroll')) {
      // Never mid-gesture (a corner resize, a drag, a press about to be one): once it ends (M4).
      if (deferredReason !== 'viewport') deferredReason = reason;
      return;
    }
    // Nor for a grown chrome while the corner is being dragged: the release measures it (endResize).
    if (press?.kind === 'resize' && press.from) return;
    const viewport = viewportSize(document, window);
    if (moved && viewport.width >= SHEET_WIDTH) {
      if (reason !== 'scroll') placeMoved();
      return;
    }
    if (reason === 'chrome' || reason === 'size') {
      if (docked) dock(docked);
      else place(reason === 'chrome' ? followSide : null);
      return;
    }
    const sheet = viewport.width < SHEET_WIDTH;
    if (sheet && reason === 'scroll') return; // the sheet stays docked
    // Without a way to read it again (a test, an anchor that never moves), the last anchor stands.
    const now = anchorSource?.reread ? anchorSource.reread(reason === 'viewport' ? { force: true } : undefined) : lastAnchor;
    if (reason === 'scroll' && now && lastAnchor && !docked && movedUnder(now, lastAnchor, SCROLL_SLACK)) return;
    if (now) {
      lastAnchor = now;
      cancelRetry();
      retriesRun = 0;
    } else if (!sheet && isKept()) {
      armRetry(inRetry);
    }
    if (sheet) {
      place();
      return;
    }
    const action = followAnchor(
      now,
      viewport,
      { kept: isKept(), moved: false, sheet: false, side: reason === 'scroll' ? followSide : null, lastKnown: lastAnchor?.rect ?? null },
      measureChrome(placedWidth(viewport.width, userSize)).chrome,
      userSize,
    );
    reposition(action);
  }

  /**
   * One trailing re-place after a failed re-anchor (N1), through the normal follow path. `continued`: the
   * failure was a retry's own, so the wait doubles, and after RETRIES of them nothing more is armed (M-d).
   */
  function armRetry(continued: boolean): void {
    cancelRetry();
    if (!continued) retriesRun = 0;
    if (retriesRun >= RETRIES) return;
    const wait = REANCHOR_RETRY_MS * 2 ** retriesRun;
    retriesRun++;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      inRetry = true;
      try {
        placeAgain('scroll');
      } finally {
        inRetry = false;
      }
    }, wait);
  }

  function cancelRetry(): void {
    if (retryTimer !== null) clearTimeout(retryTimer);
    retryTimer = null;
  }

  /** A scroll, a resize or a zoom: placed again on the next frame, at most once per frame. */
  function schedule(reason: 'viewport' | 'scroll'): void {
    if (pendingReason !== 'viewport') pendingReason = reason;
    if (placeFrame !== null) return;
    placeFrame = window.requestAnimationFrame(() => {
      placeFrame = null;
      const why = pendingReason ?? 'viewport';
      pendingReason = null;
      placeAgain(why);
    });
  }

  /** The popup's box on screen now: its placement and its layout height. */
  function currentBox(): Rect | null {
    if (!popupEl || !placement) return null;
    const height = num(popupEl.offsetHeight);
    const top = placement.top ?? viewportSize(document, window).height - (placement.bottom ?? 0) - height;
    return { left: placement.left, top, right: placement.left + placement.width, bottom: top + height };
  }

  /** It can be moved now: open, placed, and not the sheet. */
  function canMove(): boolean {
    return !!popupEl?.classList.contains('visible') && !!placement && canDrag(placement.mode);
  }

  /** The reader dragged it (or moved it by keys) to `box`: moved from now on, kept, and placed there. */
  function moveTo(box: Rect): void {
    if (!popupEl) return;
    const was = moved !== null;
    moved = { left: box.left, top: box.top, width: box.right - box.left };
    everMoved = true;
    docked = null;
    popupEl.setAttribute('data-moved', 'true');
    placeMoved();
    if (!was) for (const listener of [...movedListeners]) listener();
  }

  /**
   * The reader is resizing it to `box`: while the corner is dragged the box follows the pointer exactly
   * (its top left stays, its height fixed), except that an unmoved popup above its highlight, made
   * shorter, keeps its bottom edge and its top comes down (Task 14, the user's note; the caller builds
   * that box). A resize alone neither moves it nor keeps it (conflict 12);
   * a moved popup stays moved, at the box's top left. The size is settled and saved when the resize
   * ends (endResize), never here.
   */
  function resizeTo(box: Rect): void {
    if (!popupEl || !placement) return;
    const height = box.bottom - box.top;
    userSize = { width: box.right - box.left, height };
    if (moved) moved = { left: box.left, top: box.top, width: userSize.width };
    placement = { mode: placement.mode, left: box.left, width: userSize.width, top: box.top, bottom: null, maxHeight: height };
    show(placement, height);
    fitFooter(measureChrome());
  }

  /**
   * A resize ended. On a pointerup (`delta`: how far the pointer went from the press) the size is
   * settled and saved once (fix round 1, I1): only an axis dragged DRAG_THRESHOLD px or more takes the
   * dragged value; the other keeps the saved one, or the wide default (POPUP_WIDTH, MAX_HEIGHT: 420 × 560,
   * fitted to the window on every open) when none is saved. Neither axis dragged: nothing is
   * saved and the size stays what it was. A size that is not usable (resolvePopupSize: under 280 × 200,
   * possible in a window under 216 px tall) is never saved either (M2). A resize ended any other way
   * (pointercancel, a lost capture: `delta` null) keeps the size shown and saves nothing (M8).
   * Either way the fixed height goes at once (M1): the box stays where it is, its width exact, and its
   * height becomes this popup's MAXIMUM, so a short answer shrinks to its content and a long one fills
   * to it and scrolls.
   *
   * The edge that stays is the one the popup is placed by (P13): the top, so it grows downward; or, for a
   * popup above its highlight, the bottom, so whatever grows later (the footer, the answer) goes up and
   * never over the highlight. That edge is where the corner was let go, or just above the highlight when
   * the corner was dragged over it.
   */
  function endResize(delta: { dx: number; dy: number } | null): void {
    if (!popupEl || !placement) return;
    resizeEndedAt = Date.now();
    const viewport = viewportSize(document, window);
    if (delta && userSize) {
      const wide = Math.abs(delta.dx) >= DRAG_THRESHOLD;
      const tall = Math.abs(delta.dy) >= DRAG_THRESHOLD;
      // G2 (the user's answer 2, 2026-12-19): the axis the reader did not drag takes the wide default, not
      // this window's: POPUP_WIDTH and MAX_HEIGHT. Placement fits both to the window on every open, so a
      // short or narrow window does not cap every later popup low.
      const base = savedSize ?? { width: POPUP_WIDTH, height: MAX_HEIGHT };
      const next = wide || tall ? resolvePopupSize({ width: wide ? userSize.width : base.width, height: tall ? userSize.height : base.height }) : null;
      if (next) {
        savedSize = next;
        sizeMemory?.save({ ...next });
      }
      userSize = savedSize ? { ...savedSize } : null;
    }
    const top = placement.top ?? currentBox()?.top ?? 0;
    const left = placement.left;
    const width = Math.max(0, Math.min(userSize?.width ?? popupWidth(viewport.width), viewport.width - EDGE_MARGIN - left));
    const measured = measureChrome(width);
    const limits = resizeLimits(viewport, measured.chrome);
    const cap = userSize ? Math.max(userSize.height, limits.fullHeight) : limits.cap;
    if (placement.mode === 'above' && !moved && lastAnchor) {
      // While the corner is dragged the box is exactly its maximum height (resizeTo).
      const edge = Math.min(top + placement.maxHeight, lastAnchor.rect.top - ANCHOR_GAP, viewport.height - EDGE_MARGIN);
      const roomAbove = edge - EDGE_MARGIN;
      if (roomAbove < limits.minHeight) return place('above'); // the wrapped chrome no longer fits here: above it afresh, else the D1 rules
      placement = { mode: 'above', left, width, top: null, bottom: viewport.height - edge, maxHeight: Math.min(cap, roomAbove) };
      show(placement, null);
      fitFooter(measured);
      return;
    }
    const maxHeight = Math.max(0, Math.min(cap, viewport.height - EDGE_MARGIN - top));
    if (moved) moved = { left, top, width };
    placement = { mode: placement.mode, left, width, top, bottom: null, maxHeight };
    show(placement, null);
    fitFooter(measured);
  }

  /**
   * A double-click on the corner: the default size again, here and for every later popup (the remembered
   * size is cleared). Ignored while a resize is in progress and just after one ends.
   */
  function resetSize(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation(); // never the header's snap back
    if (press?.from) return;
    if (Date.now() - resizeEndedAt < RESET_GUARD_MS) return;
    if (!canMove() || !popupEl) return;
    popupEl.style.height = ''; // nothing explicit is measured below (M7)
    userSize = null;
    savedSize = null;
    if (moved) moved = { ...moved, width: popupWidth(viewportSize(document, window).width) };
    sizeMemory?.clear();
    placeAgain('size');
  }

  /** Back next to its highlight, following again: the move is forgotten; the size set with the corner is kept (conflict 12). */
  function snapBack(): void {
    if (!popupEl?.classList.contains('visible')) return;
    endPress();
    if (moved) {
      // A short glide back (left and top only; none with reduce-motion, popupStyle.ts).
      popupEl.classList.add('snapping');
      if (snapTimer !== null) clearTimeout(snapTimer);
      const el = popupEl;
      snapTimer = setTimeout(() => {
        snapTimer = null;
        el.classList.remove('snapping');
      }, SNAP_MS);
    }
    moved = null;
    popupEl.removeAttribute('data-moved');
    placeAgain('viewport'); // the anchor read again: the highlight may have moved since
  }

  /**
   * Kept: outside clicks, page Escapes and scrolls do not close it (v10: something typed or sent;
   * conflict 11: moved; Task 10 ruling: once moved, still kept after a snap back).
   */
  function isKept(): boolean {
    return sticky || moved !== null || everMoved;
  }

  /** A primary-button press on `el` starts a press of `kind`; it becomes a drag after DRAG_THRESHOLD px. */
  function beginPress(kind: 'move' | 'resize', event: PointerEvent, el: HTMLElement): void {
    endPress();
    // No text selection, no focus change, the page's own selection untouched.
    event.preventDefault();
    press = { kind, pointerId: event.pointerId, x: event.clientX, y: event.clientY, el, from: null };
    try {
      el.setPointerCapture?.(event.pointerId);
    } catch {
      // The pointer is already gone (released before this ran): the press ends with its pointerup.
    }
  }

  function endPress(): void {
    if (!press) return;
    const { el, pointerId } = press;
    press = null;
    popupEl?.classList.remove('dragging', 'resizing');
    try {
      if (el.hasPointerCapture?.(pointerId)) el.releasePointerCapture(pointerId);
    } catch {
      // Nothing to release.
    }
    // What a scroll, resize or zoom asked for during the press, on the next frame (after the resize's end).
    const deferred = deferredReason;
    deferredReason = null;
    if (deferred) schedule(deferred);
  }

  /** The header: a press anywhere but on its buttons moves the popup. */
  function onHeaderPointerDown(event: PointerEvent): void {
    if (event.button !== 0) return;
    const target = event.target as Element | null;
    // A press on Simplify or × (or anything inside them) is a click, never a drag (Review Focus 2).
    if (target?.closest?.('button, a, input, textarea')) return;
    if (!canMove() || !headerEl) return;
    beginPress('move', event, headerEl);
  }

  function onResizePointerDown(event: PointerEvent, handle: HTMLElement): void {
    if (event.button !== 0 || !canMove()) return;
    beginPress('resize', event, handle);
  }

  function onPressMove(event: PointerEvent): void {
    if (!press || event.pointerId !== press.pointerId || !popupEl) return;
    const dx = event.clientX - press.x;
    const dy = event.clientY - press.y;
    if (!press.from) {
      if (!isDrag(dx, dy)) return;
      press.from = currentBox();
      if (!press.from) return endPress();
      popupEl.classList.add(press.kind === 'move' ? 'dragging' : 'resizing');
    }
    event.preventDefault();
    const viewport = viewportSize(document, window);
    const from = press.from;
    if (press.kind === 'move') {
      moveTo(moveBox(from, dx, dy, viewport));
    } else {
      // Never under 280 × 200, nor under the chrome + MIN_THREAD_HEIGHT (the footer is never clipped).
      // Down to the chrome with its context line in full, or what is left of the window under its top.
      const limits = resizeLimits(viewport, measureChrome().chrome);
      const minHeight = Math.max(limits.minHeight, Math.min(limits.fullHeight, viewport.height - EDGE_MARGIN - from.top));
      const resized = resizeBox(from, from.right - from.left + dx, from.bottom - from.top + dy, viewport, minHeight);
      // Shortened while above its highlight (and not moved): the bottom edge stays where it was and the
      // top follows the height, so no gap opens between it and the highlight (the reader's resize note).
      // Taller, below, beside, or moved: the top stays, as before.
      const shorter = resized.bottom - resized.top < from.bottom - from.top;
      resizeTo(
        shorter && placement?.mode === 'above' && !moved
          ? { ...resized, top: from.bottom - (resized.bottom - resized.top), bottom: from.bottom }
          : resized,
      );
    }
  }

  function onPressEnd(event: PointerEvent): void {
    if (!press || event.pointerId !== press.pointerId) return;
    const ended = press;
    const up = event.type === 'pointerup';
    if (ended.from && up) {
      // The click that follows is not a click (it would close an empty box, Task 6). Only that one.
      swallowClick = true;
      setTimeout(() => (swallowClick = false), 0);
    }
    endPress();
    // Saved once, on pointerup only; never during the drag, never by a clamp or a re-place.
    if (ended.from && ended.kind === 'resize') endResize(up ? { dx: num(event.clientX) - ended.x, dy: num(event.clientY) - ended.y } : null);
  }

  /** On the header and the corner, where a captured press's click lands. */
  function onSwallowedClick(event: MouseEvent): void {
    if (!swallowClick) return;
    swallowClick = false;
    event.stopPropagation();
    event.preventDefault();
  }

  /** A double-click on the header (not on its buttons) snaps it back. */
  function onHeaderDoubleClick(event: MouseEvent): void {
    const target = event.target as Element | null;
    if (target?.closest?.('button, a, input, textarea')) return;
    if (!canMove()) return;
    snapBack();
  }

  /** The grip: arrow keys move it 16 px, Enter or Space puts it back (a role=button). None reaches the page. */
  function onGripKeyDown(event: KeyboardEvent): void {
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      if (canMove()) snapBack();
      return;
    }
    const step = keyStep(event.key);
    if (!step) return;
    event.preventDefault(); // no page scroll
    event.stopPropagation();
    const from = canMove() ? currentBox() : null;
    if (from) moveTo(moveBox(from, step.dx, step.dy, viewportSize(document, window)));
  }

  /**
   * The chrome changed: placed again only if, with its context line in full, it no longer leaves the thread
   * its minimum; else the full text is re-capped.
   */
  function fitChrome(): void {
    if (!placement || !popupEl?.classList.contains('visible')) return;
    const measured = measureChrome();
    const { header, footer, extra = 0 } = measured.chrome;
    fitFooter(measured);
    const line = placement.mode === 'overlay' ? 0 : extra; // an overlay never holds the whole line
    if (header + footer + line + MIN_THREAD_HEIGHT > placement.maxHeight + 0.5) placeAgain('chrome');
  }

  /** A window resize or a zoom: placed again on the next frame, at most once per frame. */
  function onViewportResize(): void {
    schedule('viewport');
  }

  /**
   * A scroll anywhere on the page (Task 10): heard by one capture, passive listener on `document`, which
   * hears every element's scroll, including scrollers added later (the Gemini app adds a second one on
   * send), so no scroller is ever kept. A scroll inside our own popup is not the page's (step 1 found it
   * never reaches `document`; filtered on the host as well).
   */
  function onPageScroll(event: Event): void {
    const target = event.target as Node | null;
    if (hostEl && target && target !== document && hostEl.contains(target)) return;
    schedule('scroll');
  }

  function setScrollTop(top: number): void {
    if (!threadEl) return;
    threadEl.scrollTop = top;
    ownScrollTop = num(threadEl.scrollTop);
  }

  function distanceToBottom(): number {
    if (!threadEl) return 0;
    return num(threadEl.scrollHeight) - num(threadEl.clientHeight) - num(threadEl.scrollTop);
  }

  /** The fades: at an edge with more of the thread beyond it. */
  function updateEdges(): void {
    if (!bodyEl || !threadEl) return;
    bodyEl.classList.toggle('more-above', num(threadEl.scrollTop) > 1);
    bodyEl.classList.toggle('more-below', distanceToBottom() > AT_BOTTOM_SLACK);
  }

  function scrollToBottom(): void {
    if (!threadEl) return;
    setScrollTop(Math.max(0, num(threadEl.scrollHeight) - num(threadEl.clientHeight)));
    pinned = true;
    if (newEl) newEl.hidden = true;
    updateEdges();
  }

  /**
   * The thread's content just changed: a scroll the browser makes for it (clamping a position past a
   * shorter content's end) is not the reader's, so it never turns following on.
   */
  function noteOwnPosition(): void {
    if (threadEl) ownScrollTop = num(threadEl.scrollTop);
  }

  /** A new item starts (item 4): it is not followed; its start comes to the top once it does not fit. */
  function beginItem(start: HTMLElement | null): void {
    itemStart = start;
    anchorPending = start !== null;
    pinned = false;
    if (newEl) newEl.hidden = true;
  }

  /** The item is done, failed or gone: nothing more to anchor, and no "↓ New" for it. */
  function endItem(): void {
    itemStart = null;
    anchorPending = false;
    if (newEl) newEl.hidden = true;
  }

  /** Where `el` starts in the thread's content, as a scroll position that puts it at the top. */
  function scrollTopFor(el: HTMLElement): number {
    return Math.max(0, num(el.offsetTop) - ITEM_TOP_INSET);
  }

  /** The item does not fit in the view (it runs past the bottom, or starts above the top): its start to the top, once. */
  function anchorItem(): void {
    if (!anchorPending || pinned || !itemStart || !threadEl || !itemStart.isConnected) return;
    const top = scrollTopFor(itemStart);
    const fits = top >= num(threadEl.scrollTop) - 1 && distanceToBottom() <= AT_BOTTOM_SLACK;
    if (fits) return;
    anchorPending = false;
    setScrollTop(top);
  }

  /** New text went into the thread: followed when pinned; else the item's start is kept in view, and "↓ New" shows text below. */
  function afterNewText(): void {
    noteOwnPosition();
    if (pinned) return scrollToBottom();
    anchorItem();
    if (newEl && itemStart && distanceToBottom() > AT_BOTTOM_SLACK) newEl.hidden = false;
    updateEdges();
  }

  /** The thread changed size or shape, with nothing new to read: a pinned view stays at the bottom. */
  function keepPlace(): void {
    noteOwnPosition();
    if (pinned) scrollToBottom();
    else updateEdges();
  }

  /**
   * Scroll the thread itself, never the page (scrollIntoView could scroll the chat), so that the
   * banner `el` is seen whole, its top edge clear of the top fade (batch B step 0, item 2: it used to
   * go to the very top of the view, under the fade, and a banner first in the thread sat at 16 px).
   * The thread's own top (0) when the banner is first; else a fade's height above the banner. A thread
   * that ends at the banner (a follow-up's) can't scroll further than its end, so a banner that fits
   * ends up whole above the bottom edge, which has no fade at the very end. A banner taller than the
   * view keeps its top edge clear and runs off the bottom. The scroll is the popup's own (setScrollTop).
   */
  function scrollThreadTo(el: HTMLElement): void {
    const top = Math.max(0, num(el.offsetTop) - TOP_FADE_PX);
    const maxScroll = Math.max(0, num(threadEl?.scrollHeight) - num(threadEl?.clientHeight));
    setScrollTop(maxScroll > 0 ? Math.min(top, maxScroll) : top);
    pinned = distanceToBottom() <= AT_BOTTOM_SLACK;
    if (pinned && newEl) newEl.hidden = true;
    updateEdges();
  }

  function onThreadScroll(): void {
    if (!threadEl) return;
    const ours = ownScrollTop !== null && Math.abs(num(threadEl.scrollTop) - ownScrollTop) < 1;
    ownScrollTop = null;
    if (!ours) {
      pinned = distanceToBottom() <= AT_BOTTOM_SLACK;
      // The reader moved the view: the item's start is never brought back over their scroll (fix round 2, M1).
      anchorPending = false;
    }
    if (pinned && newEl) newEl.hidden = true;
    updateEdges();
  }

  /**
   * Chromium holds a busy live region's events (whether it replays them is not established), so busy
   * is set BEFORE a new answer's first change and cleared BEFORE an answer's (or a failure's) final
   * change: that last change is then announced once (fix round 1).
   */
  function setBusy(busy: boolean): void {
    threadEl?.setAttribute('aria-busy', String(busy));
  }

  /**
   * Focus goes into the thread (Simplify can no longer hold it). The thread is a scroller, which Chrome
   * already puts in the Tab order with no tabindex (Task 5 relies on that), so it gets a tabindex only for
   * this focus() call and loses it on blur: it is never taken out of the Tab order.
   */
  function focusThread(): void {
    const el = threadEl;
    if (!el) return;
    if (!el.hasAttribute('tabindex')) {
      el.setAttribute('tabindex', '-1');
      el.addEventListener('blur', () => el.removeAttribute('tabindex'), { once: true });
    }
    el.focus({ preventScroll: true });
  }

  /** Focus is in the popup: the document reports our shadow host as its active element. */
  function focusIsInside(): boolean {
    const active = document.activeElement;
    return !!hostEl && !!active && (active === hostEl || hostEl.contains(active));
  }

  /** Focus came in from the page: remember where, to give it back on close. */
  function onFocusIn(event: FocusEvent): void {
    const from = event.relatedTarget as HTMLElement | null;
    if (!from || !popupEl || popupEl.contains(from)) return;
    if (from === document.body || from === document.documentElement || typeof from.focus !== 'function') return;
    returnFocus = from;
  }

  /** Only after a click (or Tab) took focus in; a fresh popup never had it. */
  function giveFocusBack(): void {
    const target = returnFocus;
    returnFocus = null;
    if (!focusIsInside()) return;
    if (target?.isConnected) {
      target.focus({ preventScroll: true });
      if (!focusIsInside()) return;
      // Still here: it can no longer take focus (disabled, hidden, inert).
    }
    // The element is gone or refused focus: let go of it rather than leave it in a hidden popup.
    const root = popupEl?.getRootNode() as (Node & DocumentOrShadowRoot) | undefined;
    (root?.activeElement as HTMLElement | null | undefined)?.blur?.();
  }

  /** The first explanation waits behind 3 placeholder lines; a follow-up's answer says "Thinking…". */
  function newAnswerElement(waiting: 'skeleton' | 'thinking'): HTMLDivElement {
    const el = document.createElement('div');
    el.className = 'popup-answer';
    if (waiting === 'thinking') {
      el.innerHTML = THINKING;
    } else {
      const skeleton = document.createElement('div');
      skeleton.className = 'popup-skeleton';
      skeleton.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < SKELETON_LINES; i++) {
        const line = document.createElement('div');
        line.className = 'popup-skeleton-line';
        skeleton.append(line);
      }
      el.append(skeleton);
    }
    return el;
  }

  /** The latest answer from the buffer; `streaming` ends it with the caret. */
  function render(streaming: boolean): void {
    if (!answerEl) return;
    const html = marked.parse(buffer, { async: false }) as string;
    answerEl.innerHTML = DOMPurify.sanitize(html);
    if (streaming) appendCaret(answerEl);
  }

  function setFooterLine(short: string, full: string, more = 0): void {
    if (!contextEl || !contextTextEl || !contextMoreEl || !infoEl || !contextFullEl) return;
    contextEl.hidden = short === '' && full === '';
    if (contextTextEl.textContent !== short) {
      lineScroll = 0; // a new line starts at its start
      contextTextEl.scrollTop = 0;
    }
    contextTextEl.textContent = short;
    contextMoreEl.textContent = more > 0 ? `+${more} more` : '';
    contextMoreEl.hidden = more <= 0;
    // The ⓘ's name says when warnings are behind it; "+N more" is inside the button, so a click on it is a click on ⓘ.
    const name = more > 0 ? `${INFO_NAME} (${more} more warning${more === 1 ? '' : 's'})` : INFO_NAME;
    infoEl.setAttribute('aria-label', name);
    infoEl.title = name;
    contextFullEl.textContent = full;
    // Nothing more behind the ⓘ: it stays as the line's icon, but does nothing.
    infoEl.disabled = full === '' || full === short;
    if (infoEl.disabled) setFullShown(false);
    keepPlace();
    // G2 (review I1): the line may wrap to more lines (or back to one); the footer is measured again,
    // so the thread keeps its minimum. Placed again only when it no longer does (like every chrome change).
    fitChrome();
  }

  function setFullShown(shown: boolean): void {
    if (!infoEl || !contextFullEl) return;
    contextFullEl.hidden = !shown;
    if (!shown) contextFullEl.style.maxHeight = '';
    infoEl.setAttribute('aria-expanded', String(shown));
    keepPlace(); // the full text takes room from the thread
    fitChrome(); // never more than leaves the thread its minimum (M3)
  }

  function submit(): void {
    if (!canSend || !inputEl || !handlers?.onAsk || boxIsEmpty()) return;
    handlers.onAsk(inputEl.value);
  }

  /** Empty: nothing but spaces, so nothing to send and nothing to lose. */
  function boxIsEmpty(): boolean {
    return !inputEl || inputEl.value.trim() === '';
  }

  /** The Send arrow is faded (disabled) while the box is empty, and while sending has to wait (conflict 4). */
  function updateSend(): void {
    if (sendEl) sendEl.disabled = !canSend || boxIsEmpty();
  }

  /** Nothing, the Ask a follow-up button, or the box: as composerView says for this popup's flags. */
  function renderComposer(): void {
    if (!askEl || !composerEl) return;
    const view: ComposerView =
      thread && handlers?.onAsk ? composerView(thread, { boxOpened, sentAny }) : { mode: 'hidden', canSend: false };
    askEl.hidden = view.mode !== 'button';
    composerEl.hidden = view.mode !== 'box';
    canSend = view.canSend;
    updateSend();
    keepPlace(); // the box appearing (or going) changes the thread's room
    fitChrome(); // the box may need more room than the placement left: the footer is never clipped
  }

  /** The button (or "/") opens the box, with the cursor in it. */
  function openBox(): void {
    boxOpened = true;
    renderComposer();
    if (composerEl && !composerEl.hidden) inputEl?.focus({ preventScroll: true });
  }

  /** The box can close again: it is open, empty, and nothing was sent from it. */
  function boxCanClose(): boolean {
    return !!composerEl && !composerEl.hidden && boxOpened && !sentAny && boxIsEmpty();
  }

  /**
   * The empty box closes and the button comes back; after an Escape, focus goes to the button (ruling 7).
   * Only ever called for an empty box nothing was sent from, so nothing is left to lose: the popup is no
   * longer sticky from a draft typed and then cleared (ruling 1's reasoning). A sent question or a
   * draft never gets here, and keeps it sticky (v10).
   */
  function closeBox(focusButton: boolean): void {
    boxOpened = false;
    sticky = false;
    if (inputEl) inputEl.value = '';
    renderComposer();
    if (focusButton && askEl && !askEl.hidden) askEl.focus({ preventScroll: true });
  }

  /** Escape in the box (conflict 8): empty and never sent from closes the box; empty after a send closes the popup; text stays. */
  function onBoxEscape(): void {
    if (boxCanClose()) closeBox(true);
    else if (boxIsEmpty()) close();
    // With text: nothing, the draft is kept.
  }

  /** A key of an input method's composition (an Escape that cancels it, an Enter that commits it) is never ours (M1). */
  function composing(event: KeyboardEvent): boolean {
    return event.isComposing || event.keyCode === 229;
  }

  /**
   * One keydown listener on the popup root (M1, M8). Escape from anywhere in the popup (the box and the
   * Send arrow handle their own first, per section 11) closes it, and the page never sees it; Space and
   * Enter on a popup button are for the popup only. The buttons' own behaviour is untouched: nothing is
   * prevented here, only stopped from going on to the page.
   */
  function onPopupKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.stopPropagation();
      if (!composing(event)) close();
      return;
    }
    if (event.key === ' ' || event.key === 'Enter') {
      event.stopPropagation();
      return;
    }
    onSlash(event);
  }

  /** The key's release: the page's shortcuts listen for it too (M8). */
  function onPopupKeyUp(event: KeyboardEvent): void {
    if (event.key === ' ' || event.key === 'Enter' || event.key === 'Escape') event.stopPropagation();
  }

  /**
   * A typing key (one printable character, no Ctrl, Meta or Alt but AltGr, not during IME composition;
   * "/" is one) pressed with focus in the popup, outside the box (a key event's target is the focused
   * element; the composed path names the host from any listener, inside the shadow root or on window).
   * In the box it is just a character. The same rule as ChatGPT's page-world guard (`isTypingKey`).
   */
  function keyIsOurs(event: KeyboardEvent): boolean {
    return isTypingKey(event) && inPopupOutsideBox(event);
  }

  /** The key's target (the focused element) is in the popup and is not our text box. */
  function inPopupOutsideBox(event: Event): boolean {
    if (!hostEl || !event.composedPath().includes(hostEl)) return false;
    const target = event.composedPath()[0] ?? event.target;
    return !inputEl || target !== inputEl;
  }

  /** The "/" keydown just taken, so its keyup (which lands in the box, where focus went) is ours too. */
  let slashTaken = false;

  /**
   * A typing key or "/" while focus is in the popup, outside the box, is ours and never the page's; "/"
   * opens the box or moves into it (Task 16a fix 1). Heard on window in the CAPTURE phase (registered once,
   * below), where it is prevented and stopped, before every document and bubble listener. A stop on the
   * way up (on the popup root, as before) comes after every capture-phase page listener: ChatGPT has
   * keydown listeners in the capture phase on window and document, and with the old stop it still typed
   * "/" into its composer (V12-U7). Task 16c: every typing key, not only "/": on claude.ai a listener on
   * the bubble path between our host and document ignored our preventDefault, focused its composer and
   * typed the character there (V12-U7b). A page window capture listener registered before ours is the
   * one thing this cannot beat (ChatGPT's: the page-world guard, `content/pageKeyGuard.ts`). Neither
   * typed nor seen by the page, even when there is nothing to open yet. Also on the popup root, which
   * only matters where the window listener is not there (once it ran, the root never sees the key).
   */
  function onSlash(event: KeyboardEvent): void {
    if (!keyIsOurs(event)) {
      slashTaken = false; // any other keydown ends a taken "/": its keyup never came back to us (review Minor 1)
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.key === '/') runSlash();
    else slashTaken = false; // a letter is no shortcut of ours: it only ends a taken "/", as any keydown does
  }

  /** What a taken "/" does: opens the box, or moves into it when it is already open. */
  function runSlash(): void {
    slashTaken = true;
    if (!askEl || !composerEl || !inputEl) return;
    if (!askEl.hidden) openBox();
    else if (!composerEl.hidden) inputEl.focus({ preventScroll: true });
  }

  /**
   * A key ChatGPT's early page-world guard took (Task 16b, `content/pageKeyGuard.ts`): it prevented and
   * stopped the keydown on window before any other listener, ours included (so onSlash and the root's
   * handler never see it), and hands it back here as an event on our host, its `detail` the key. A "/"
   * runs the "/" behaviour; any other taken key (a typing key: the popup has no letter shortcuts) only ends
   * a taken "/", as any keydown does in onSlash. Ignored while the popup is not shown (the page can
   * dispatch this event too: at worst it opens our own box).
   */
  function onGuardHandBack(event: Event): void {
    const key = (event as CustomEvent<unknown>).detail;
    if (typeof key !== 'string' || !popupEl?.classList.contains('visible')) return;
    if (key === '/') runSlash();
    else slashTaken = false;
  }

  /** The release of a "/" taken above (M8: the page's shortcuts listen for keyups too). */
  function onSlashUp(event: KeyboardEvent): void {
    if (event.key !== '/' || !slashTaken) return;
    slashTaken = false;
    if (hostEl && event.composedPath().includes(hostEl)) event.stopImmediatePropagation();
  }

  /**
   * A character key on a popup control (Simplify, the header, the Ask button) is never the page's (Task 16a
   * fix round 1, review Minor 2). ChatGPT has a window keypress listener that, when the focused element
   * (for focus in our shadow root: our host) is not editable, focuses its composer, so the character is
   * typed there: the main chat changed. Heard on window in the capture phase, like "/", and only stopped,
   * never prevented, so a button's own Enter and Space work as before. Nothing of ours listens for
   * keypress outside the box, and in the box (where typing must work) it is left to v10's isolation.
   * No beforeinput is needed: it fires only on an editable target, and the only one in the popup is the box.
   */
  function onPopupKeyPress(event: KeyboardEvent): void {
    if (inPopupOutsideBox(event)) event.stopImmediatePropagation();
  }

  /** A click elsewhere in the popup closes an empty box that nothing was sent from. */
  function onPopupClick(event: MouseEvent): void {
    const target = event.target as Node | null;
    if (target && (composerEl?.contains(target) || askEl?.contains(target))) return;
    if (boxCanClose()) closeBox(false);
  }

  /**
   * Once sticky, the user works on the page with the popup open, so an Escape there (cancelling a
   * message edit, closing a site menu) is not for us: it closes the popup only when it comes from
   * inside the popup, or from no particular element and unused by the page.
   */
  function escapeIsForPopup(event: KeyboardEvent): boolean {
    const target = event.target as Node | null;
    if (hostEl && target && hostEl.contains(target)) return true;
    if (event.defaultPrevented) return false;
    return target === document.body || target === document.documentElement || target === document;
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || composing(event)) return;
    if (isKept() && !escapeIsForPopup(event)) return;
    close();
  }

  function onPointerDown(event: PointerEvent): void {
    if (isKept()) return;
    if (hostEl && !hostEl.contains(event.target as Node)) close();
  }

  function attachGlobalListeners(): void {
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);
    // A zoom change fires the window's resize; a pinch zoom only the visual viewport's.
    window.addEventListener('resize', onViewportResize);
    listenedViewport = window.visualViewport ?? null;
    listenedViewport?.addEventListener('resize', onViewportResize);
    document.addEventListener('scroll', onPageScroll, { capture: true, passive: true });
  }

  function detachGlobalListeners(): void {
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('resize', onViewportResize);
    listenedViewport?.removeEventListener('resize', onViewportResize);
    listenedViewport = null;
    document.removeEventListener('scroll', onPageScroll, { capture: true });
    if (placeFrame !== null) window.cancelAnimationFrame(placeFrame);
    placeFrame = null;
    pendingReason = null;
    deferredReason = null;
    cancelRetry();
  }

  function close(): void {
    if (!popupEl?.classList.contains('visible')) return;
    const el = popupEl;
    el.classList.remove('visible');
    // Still drawn, fading and taking no clicks, for CLOSE_MS (none with reduce-motion: CSS).
    el.classList.add('closing');
    const token = ++closeToken;
    setTimeout(() => {
      if (token === closeToken) el.classList.remove('closing');
    }, CLOSE_MS);
    endPress(); // a drag or resize in progress ends with the popup
    detachGlobalListeners();
    giveFocusBack();
    setBusy(false);
    const callback = handlers?.onClose;
    handlers = null;
    callback?.();
  }

  function button(className: string, text: string): HTMLButtonElement {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = className;
    el.textContent = text;
    return el;
  }

  const ui = await createShadowRootUi(ctx, {
    name: POPUP_HOST_TAG, // 'highlight-explainer-popup', never renamed (CLAUDE.md); the page-world guard finds it by it
    position: 'inline',
    anchor: 'body',
    css: `${themeCss()}\n${POPUP_STYLE}`,
    onMount(container, shadow) {
      hostEl = shadow.host as HTMLElement;
      hostEl.addEventListener(GUARD_HANDBACK_EVENT, onGuardHandBack);

      const popup = document.createElement('div');
      popup.className = 'popup';
      popup.setAttribute('data-theme', 'light');
      // Not modal: the page stays usable. Focusable by a click inside (not by Tab), so a click moves
      // focus into the popup and closing can give it back.
      popup.setAttribute('role', 'dialog');
      popup.setAttribute('aria-label', 'Explanation');
      popup.setAttribute('tabindex', '-1');
      popup.addEventListener('focusin', onFocusIn);
      popup.addEventListener('keydown', onPopupKeyDown);
      popup.addEventListener('keyup', onPopupKeyUp);
      popup.addEventListener('click', onPopupClick);
      // Task 9: the pointer is captured by the header (or the corner) during a press, so its moves and
      // its end bubble here. The click that ends a drag lands on the capturing element, and is swallowed
      // there (onSwallowedClick) before it reaches the popup's own click handling.
      popup.addEventListener('pointermove', onPressMove);
      popup.addEventListener('pointerup', onPressEnd);
      popup.addEventListener('pointercancel', onPressEnd);
      popup.addEventListener('lostpointercapture', onPressEnd);

      // Header: grip · mark · "Explain" · badge · Simplify · ×. The whole header drags the popup; the
      // grip is its hint, and its keyboard way (Task 9).
      const header = document.createElement('div');
      header.className = 'popup-header';
      header.addEventListener('pointerdown', onHeaderPointerDown);
      header.addEventListener('dblclick', onHeaderDoubleClick);
      header.addEventListener('click', onSwallowedClick);
      headerEl = header;

      const grip = document.createElement('div');
      grip.className = 'popup-grip';
      grip.setAttribute('role', 'button');
      grip.setAttribute('tabindex', '0');
      grip.setAttribute('aria-label', 'Move');
      grip.title = 'Move: drag the header, or use the arrow keys. Enter or a double-click puts it back.';
      grip.append(gripIcon());
      grip.addEventListener('keydown', onGripKeyDown);

      const mark = glossMark(16);
      mark.classList.add('popup-mark');
      mark.setAttribute('aria-hidden', 'true');
      mark.setAttribute('focusable', 'false');

      const title = document.createElement('span');
      title.className = 'popup-title';
      title.textContent = 'Explain';

      const badge = document.createElement('span');
      badge.className = 'popup-badge';
      badge.hidden = true;

      const simpler = button('popup-button popup-simpler', 'Simplify');
      simpler.hidden = true;
      simpler.addEventListener('click', () => {
        // aria-disabled, not `disabled`: a focused button that becomes disabled drops focus to <body>
        // (Batch C item 5). While it is unavailable a press does nothing.
        if (simpler.getAttribute('aria-disabled') !== 'true') handlers?.onSimpler?.();
      });

      const closeButton = button('popup-close', '');
      closeButton.setAttribute('aria-label', 'Close');
      closeButton.title = 'Close';
      closeButton.append(closeIcon());
      closeButton.addEventListener('click', () => close());

      const actions = document.createElement('div');
      actions.className = 'popup-actions';
      actions.append(simpler, closeButton);
      header.append(grip, mark, title, badge, actions);

      const quote = document.createElement('div');
      quote.className = 'popup-quote';
      quote.hidden = true;

      // The thread's box: the thread, the fades at its edges and the "↓ New" pill over its bottom.
      const body = document.createElement('div');
      body.className = 'popup-body';
      const threadBox = document.createElement('div');
      threadBox.className = 'popup-thread';
      threadBox.setAttribute('aria-live', 'polite');
      threadBox.setAttribute('aria-busy', 'false');
      threadBox.addEventListener('scroll', onThreadScroll);
      if (typeof ResizeObserver !== 'undefined') {
        // A window resize or zoom: a pinned view stays at the bottom.
        new ResizeObserver(() => {
          if (popup.classList.contains('visible')) keepPlace();
        }).observe(threadBox);
      }
      const newButton = button('popup-button popup-new', '');
      const arrow = document.createElement('span');
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = '↓';
      newButton.append(arrow, ' New');
      newButton.title = 'Scroll down to the new text';
      newButton.hidden = true;
      newButton.addEventListener('click', () => {
        const hadFocus = (popup.getRootNode() as Node & Partial<DocumentOrShadowRoot>).activeElement === newButton;
        scrollToBottom();
        // It hides itself: keep focus in the popup rather than drop it to the page.
        if (hadFocus) popup.focus({ preventScroll: true });
      });
      body.append(threadBox, newButton);

      // Footer: a row with the context line (ⓘ · short text) and, at its right end, the Ask a
      // follow-up button; the full context text below it when opened; the follow-up box.
      const footer = document.createElement('div');
      footer.className = 'popup-footer';
      footerEl = footer;
      const footerRow = document.createElement('div');
      footerRow.className = 'popup-footer-row';
      footerRowEl = footerRow;

      const context = document.createElement('div');
      context.className = 'popup-context';
      // [ⓘ +N more][short text…]: "+N more" says how many further warnings are behind the ⓘ (a
      // warning cut from the line must not look like nothing). It is part of the ⓘ button, so it
      // toggles the same full text and shares its name and aria-expanded.
      const info = button('popup-info', '');
      info.setAttribute('aria-label', INFO_NAME);
      info.title = INFO_NAME;
      info.setAttribute('aria-expanded', 'false');
      const contextMore = document.createElement('span');
      contextMore.className = 'popup-context-more';
      contextMore.setAttribute('aria-hidden', 'true'); // the button's name carries the count
      contextMore.hidden = true;
      info.append(infoIcon(), contextMore);
      const contextText = document.createElement('span');
      contextText.className = 'popup-context-text';
      context.append(info, contextText);

      const contextFull = document.createElement('div');
      contextFull.className = 'popup-context-full';
      contextFull.hidden = true;
      info.addEventListener('click', () => {
        if (!info.disabled) setFullShown(contextFull.hidden);
      });

      // Outlined pill, speech bubble, right end of the row; the box replaces it once pressed. Enter and
      // Space open the box here, before the button's own click: the key's default is cancelled so no
      // space lands in the box, and the page never sees it.
      const ask = button('popup-button popup-ask', '');
      ask.hidden = true;
      const askLabel = document.createElement('span');
      askLabel.textContent = ASK_LABEL;
      ask.append(bubbleIcon(), askLabel);
      ask.addEventListener('click', () => openBox());
      ask.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        event.stopPropagation();
        openBox();
      });
      footerRow.append(context, ask);

      // The box: grows to 4 lines; the Send arrow sits inside it, at its bottom right.
      const composer = document.createElement('div');
      composer.className = 'popup-composer';
      composer.hidden = true;

      const input = document.createElement('textarea');
      input.className = 'popup-input';
      input.rows = 1;
      input.maxLength = FOLLOW_UP_MAX_CHARS;
      input.placeholder = 'Ask a follow-up question…';
      input.setAttribute('aria-label', 'Ask a follow-up question');
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          if (!composing(event)) onBoxEscape();
        } else if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
          event.preventDefault();
          submit();
        }
        event.stopPropagation();
      });
      input.addEventListener('input', () => {
        sticky = true;
        updateSend();
        if (!placement) return;
        // The box grows with its lines: a long context line gives way first. Typing never moves the popup.
        fitFooter(measureChrome());
        keepPlace();
      });
      for (const type of ISOLATED_INPUT_EVENTS) input.addEventListener(type, (event) => event.stopPropagation());

      const sendButton = button('popup-button popup-send', '');
      sendButton.setAttribute('aria-label', 'Send');
      sendButton.title = 'Send (Enter)';
      sendButton.append(sendIcon());
      sendButton.disabled = true;
      sendButton.addEventListener('click', () => submit());
      // The arrow is part of the box: an Escape on it follows the box's rule, and the page never sees it.
      sendButton.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        if (!composing(event)) onBoxEscape();
      });

      composer.append(input, sendButton);
      footer.append(footerRow, contextFull, composer);

      // The bottom-right corner resizes it (mouse only: the grip's arrow keys are the keyboard's way to
      // move it, and its size does not hide anything). Not on a sheet (CSS).
      const resize = document.createElement('div');
      resize.className = 'popup-resize';
      resize.setAttribute('aria-hidden', 'true');
      resize.title = 'Resize';
      resize.append(resizeIcon());
      resize.addEventListener('pointerdown', (event) => onResizePointerDown(event, resize));
      resize.addEventListener('click', onSwallowedClick);
      resize.addEventListener('dblclick', resetSize);

      popup.append(header, quote, body, footer, resize);
      container.append(popup);

      popupEl = popup;
      bodyEl = body;
      threadEl = threadBox;
      newEl = newButton;
      quoteEl = quote;
      badgeEl = badge;
      contextEl = context;
      contextTextEl = contextText;
      contextMoreEl = contextMore;
      infoEl = info;
      contextFullEl = contextFull;
      simplerEl = simpler;
      askEl = ask;
      composerEl = composer;
      inputEl = input;
      sendEl = sendButton;
    },
  });
  ui.mount();

  // Task 16a fix 1 (and 16c: every typing key): "/" and typing keys from inside the popup, stopped before
  // any page listener but a window-capture one the page registered before us (we load at document_idle),
  // the Explain button's Escape pattern (B10).
  // Registered once, at content-script start rather than at each open, to come before as many page
  // listeners as possible. Both only act on keys whose composed path holds our host.
  window.addEventListener('keydown', onSlash, true);
  window.addEventListener('keyup', onSlashUp, true);
  window.addEventListener('keypress', onPopupKeyPress, true);
  ctx.onInvalidated?.(() => {
    window.removeEventListener('keydown', onSlash, true);
    window.removeEventListener('keyup', onSlashUp, true);
    window.removeEventListener('keypress', onPopupKeyPress, true);
  });

  return {
    open(source: PopupAnchorSource, next: PopupHandlers, view: PopupView) {
      if (!popupEl || !threadEl) return;

      // A popup that is still open belongs to an earlier request (e.g. the Explain button was
      // activated from the keyboard, which never triggers the outside-click close). Close it
      // properly first so its onClose runs and its call is cancelled.
      if (popupEl.classList.contains('visible')) close();

      anchorSource = source;
      lastAnchor = source.anchor;
      placement = null; // nothing is placed by the chrome changes below, only once it is all set
      // Opens next to its own highlight (a move is never remembered), at the remembered size if there
      // is one (read now: a size saved in another tab applies from this open on).
      endPress();
      moved = null;
      everMoved = false;
      docked = null;
      followSide = null;
      savedSize = resolvePopupSize(sizeMemory?.remembered() ?? null);
      userSize = savedSize ? { ...savedSize } : null;
      resizeEndedAt = Number.NEGATIVE_INFINITY;
      swallowClick = false;
      popupEl.removeAttribute('data-moved');
      popupEl.classList.remove('dragging', 'resizing', 'snapping');

      handlers = next;
      closeToken++; // a fade still running from an earlier close ends now
      popupEl.classList.remove('closing');
      returnFocus = null;
      pinned = true;
      if (newEl) newEl.hidden = true;
      popupEl.setAttribute('data-theme', view.theme);
      buffer = '';
      sticky = false;
      canSend = false;
      thread = null;
      boxOpened = false;
      sentAny = false;
      pendingTurn = null;
      bannerEl = null;
      bodyOnly = false;
      footerSet = false;
      updateFooter();
      clearRegenerate();
      setBadge('');
      if (quoteEl) {
        // Shown from the first words of the answer on (conflict 7): not while loading, not on an error.
        quoteEl.textContent = view.quote;
        quoteEl.hidden = true;
      }
      if (simplerEl) {
        simplerEl.hidden = true;
        simplerEl.setAttribute('aria-disabled', 'true');
      }
      threadEl?.removeAttribute('tabindex'); // a leftover from the last popup's focus

      if (askEl) askEl.hidden = true;
      if (composerEl && inputEl && sendEl) {
        composerEl.hidden = true;
        inputEl.value = '';
        sendEl.disabled = true;
      }

      setBusy(true);
      threadEl.replaceChildren();
      answerEl = newAnswerElement('skeleton');
      threadEl.append(answerEl);
      setScrollTop(0);
      beginItem(answerEl);
      setFooterLine(READING_THE_CHAT, '');
      setFullShown(false);
      footerLoading = true;
      // Shown without taking focus: the reader stays where they were on the page.
      popupEl.classList.add('visible');
      // Placed once it is drawn (its chrome is measured), before anything is painted. The footer can
      // wrap, so it is measured at the width the popup is about to get (measureChrome).
      place();
      updateEdges();
      attachGlobalListeners();
    },

    isOpen: () => popupEl?.classList.contains('visible') ?? false,

    appendChunk(text: string) {
      if (pendingBadge !== null) {
        // First chunk of a simpler level: it replaces the greyed answer.
        buffer = '';
        setBadge(pendingBadge);
        pendingBadge = null;
        answerEl?.classList.remove('stale');
      }
      if (quoteEl && quoteEl.textContent && quoteEl.hidden) {
        quoteEl.hidden = false;
        fitChrome(); // its room was kept at open, so normally nothing moves
      }
      buffer += text;
      render(true);
      afterNewText();
    },

    markDone() {
      setBusy(false);
      clearRegenerate();
      pendingTurn = null;
      endItem(); // the bottom fade is the "more below" signal from now on
      if (buffer === '' && answerEl) {
        answerEl.innerHTML = '<p class="popup-loading">No explanation was returned.</p>';
      } else {
        render(false); // the caret goes
      }
      keepPlace();
    },

    showErrorBanner(sentence: string, action: BannerAction | null, where: BannerPlace) {
      if (!threadEl) return;
      if (where === 'top') {
        // Nothing was read, or nothing answered: the footer must not keep saying it is reading the chat.
        if (footerLoading) setFooterLine('', '');
        showAlone(makeBanner(sentence, action));
        return;
      }
      setBusy(false); // before the change, so it is announced once
      const el = makeBanner(sentence, action);
      if (where === 'above-answer' && answerEl?.isConnected) answerEl.before(el);
      else threadEl.append(el);
      // Scrolled to: below a long answer it would sit off screen and the press would look ignored.
      scrollThreadTo(el);
    },

    clearBanner() {
      removeBanner();
      keepPlace();
    },

    showInfo(sentence: string) {
      if (!threadEl) return;
      if (footerLoading) setFooterLine('', '');
      showAlone(makeBanner(sentence, null, 'info'));
    },

    showFirstRun(onOpenSettings: () => void, keyUrl: string) {
      if (footerLoading) setFooterLine('', '');
      removeBanner();
      const card = document.createElement('div');
      card.className = 'popup-first-run';
      const mark = glossMark(32);
      mark.classList.add('popup-first-run-mark');
      mark.setAttribute('aria-hidden', 'true');
      mark.setAttribute('focusable', 'false');
      const title = document.createElement('p');
      title.className = 'popup-first-run-title';
      title.textContent = FIRST_RUN.title;
      const sub = document.createElement('p');
      sub.className = 'popup-first-run-sub';
      sub.textContent = FIRST_RUN.subtitle;
      const actions = document.createElement('div');
      actions.className = 'popup-first-run-actions';
      const settings = button('popup-button popup-strong', FIRST_RUN.openSettings);
      settings.addEventListener('click', () => onOpenSettings());
      // A plain link to Google AI Studio's key page, in a new tab (not an extension call).
      const getKey = document.createElement('a');
      getKey.className = 'popup-button popup-outlined';
      getKey.href = keyUrl;
      getKey.target = '_blank';
      getKey.rel = 'noopener noreferrer';
      getKey.textContent = FIRST_RUN.getKey;
      actions.append(settings, getKey);
      card.append(mark, title, sub, actions);
      showAlone(card);
    },

    beginRetry() {
      if (!threadEl || !popupEl) return;
      // A Try again pressed from the keyboard: its button goes, so focus stays in the popup, not the page.
      const root = popupEl.getRootNode() as Node & Partial<DocumentOrShadowRoot>;
      const active = root.activeElement ?? null;
      const hadFocus = !!bannerEl && !!active && bannerEl.contains(active);
      setBusy(true); // before the new answer's first change (the banner going is one)
      removeBanner();
      bodyOnly = false;
      clearRegenerate();
      buffer = '';
      answerEl = newAnswerElement('skeleton');
      threadEl.replaceChildren(answerEl);
      if (!footerSet) {
        // Nothing was prepared yet (it failed): it is read again.
        setFooterLine(READING_THE_CHAT, '');
        footerLoading = true;
      }
      updateFooter();
      setScrollTop(0);
      beginItem(answerEl);
      updateEdges();
      if (hadFocus) popupEl.focus({ preventScroll: true });
    },

    setSimplerButton(view: SimplerButtonView) {
      if (!simplerEl) return;
      const root = popupEl?.getRootNode() as (Node & Partial<DocumentOrShadowRoot>) | undefined;
      const hadFocus = root?.activeElement === simplerEl;
      simplerEl.hidden = !view.visible || !handlers?.onSimpler;
      simplerEl.setAttribute('aria-disabled', String(!view.enabled));
      simplerEl.textContent = view.label;
      if (view.title) simplerEl.title = view.title;
      else simplerEl.removeAttribute('title');
      // It keeps focus while it is only busy (Enter on it keeps the user's place). When it is gone, or
      // at the simplest level where it can do nothing more, focus goes into the thread instead.
      if (hadFocus && (simplerEl.hidden || (!view.enabled && !view.busy))) {
        focusThread();
      }
    },

    setComposer(next: ThreadState) {
      thread = next;
      renderComposer();
    },

    setLevelBadge: setBadge,

    beginRegenerate(badge: string) {
      if (!answerEl) return;
      setBusy(true);
      removeBanner();
      previous = { buffer, badge: badgeEl?.textContent ?? '' };
      pendingBadge = badge;
      render(false);
      answerEl.classList.add('stale');
      // The rewrite is a new item: its first line comes to the top once it does not fit (on its chunks).
      beginItem(answerEl);
      keepPlace();
    },

    failRegenerate() {
      if (!answerEl) return;
      setBusy(false);
      if (previous) {
        buffer = previous.buffer;
        setBadge(previous.badge);
      }
      clearRegenerate();
      render(false);
      endItem();
      keepPlace();
    },

    beginFollowUp(question: string, options?: { retry?: boolean }) {
      if (!threadEl) return;
      setBusy(true);
      removeBanner();
      sticky = true;
      sentAny = true; // the box stays for the rest of this popup
      if (inputEl && (!options?.retry || inputEl.value.trim() === question.trim())) inputEl.value = '';
      updateSend();
      // The Send arrow just went disabled and may have held focus (a mouse send): the box has it, so the
      // next keys are not the page's (T6-1). The box stays open after a send.
      if (inputEl && composerEl && !composerEl.hidden) inputEl.focus({ preventScroll: true });
      const questionEl = document.createElement('div');
      questionEl.className = 'popup-question';
      questionEl.textContent = question;
      const nextAnswer = newAnswerElement('thinking');
      pendingTurn = { questionEl, answerEl: nextAnswer, prevAnswerEl: answerEl, prevBuffer: buffer };
      threadEl.append(questionEl, nextAnswer);
      answerEl = nextAnswer;
      buffer = '';
      // A new item, from its question: brought to the top if it does not fit, then not followed.
      beginItem(questionEl);
      afterNewText();
    },

    failFollowUp(question: string) {
      if (!threadEl) return;
      setBusy(false);
      if (pendingTurn) {
        pendingTurn.questionEl.remove();
        pendingTurn.answerEl.remove();
        answerEl = pendingTurn.prevAnswerEl;
        buffer = pendingTurn.prevBuffer;
        pendingTurn = null;
      }
      if (inputEl && boxIsEmpty()) inputEl.value = question; // never over a draft; spaces are not one
      updateSend();
      endItem();
      keepPlace();
    },

    setFooter(line) {
      footerLoading = false;
      footerSet = true;
      setFooterLine(line.short, line.full, line.more ?? 0);
    },

    hostElement: () => hostEl,

    isMoved: () => moved !== null,

    onMoved(listener: () => void) {
      movedListeners.add(listener);
      return () => void movedListeners.delete(listener);
    },

    snapBack,
    reposition,

    close,
  };
}
