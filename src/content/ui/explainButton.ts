// Shows/hides/positions the small floating "Explain" button near a selection.
// Lives in a Shadow DOM (via WXT's createShadowRootUi) so the host page's CSS can't
// distort it and it can never leak styles onto the host page either.
// v12: its colours are `var(--gl-*)` from theme.ts; `show` sets its `data-theme`, read at every
// show, so it follows the site's theme like the popup. Task 5: a 2 px Strong focus ring, at least 24 × 24.

//
// v12 Task 12 (plan section 2, D5 A and D13 A): it is placed by placeExplainButton (buttonPlacement.ts),
// clear of the site's own selection chip (the adapter's chip reader, handed in as `chips`). While it
// shows it is placed again, at most once per frame, from the selection's kept range: on any page
// mutation (a chip that arrives late, ~320 ms on ChatGPT, ~0.44 s on the Gemini app, or one that
// flips), on a scroll anywhere (one capture, passive listener on `document`, the popup's pattern from
// Task 10), and on a window or visualViewport resize (a zoom fires `resize`). It hides while the
// selection is off screen and comes back when it returns. Off screen is outside the window OR outside
// what the selection's vertically scrolling containers show (the intersection of their areas; fix rounds
// 1 and 2, M2, M5: words scrolled under a site's header or composer, or out of an inner code block). A range that collapsed or whose words left the page (a re-render, a chat
// switch, which fire no selectionchange) can never come back, so that is a full hide (fix round 1, M1).
// Fix round 5 (live check B5): a site's composer and header are drawn OVER the chat, inside every scroll
// band. coverage.ts asks the browser what is on top (elementsFromPoint) at a few points of each selected
// line and of each candidate spot, against the conversation container the adapter gives (looked up once per
// selection). Covered lines count as not there (all covered: hidden); covered spots are blocked.
// Round P (live re-test, item 2): ChatGPT's chip arrives 1-2 s late, above or below the selection, so the
// button placed where it will not come (the adapter's `predictChips`, which also asks for the selection's own
// row first) and, on every site, a button that is shown KEEPS its spot while that spot is still free (its
// offset from the selection is remembered, so a scroll still carries it along). It moves only when that very
// spot becomes blocked.
// Everything is let go when it hides. It never scrolls the page or touches the selection.

import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { glossMark } from './mark';
import { themeCss, type ThemeName } from './theme';
import { readAnchor, selectedLines } from './anchorRects';
import { placeExplainButton, type ButtonSpot, type PlacementExtras } from './buttonPlacement';
import { createCoverage, lineCovered, type CoverVerdict } from './coverage';
import { whereIs } from './follow';
import { viewportSize, type Rect } from './placement';
import { nestedBands, outsideBand, scrollingAncestors, windowScrolls } from './scrollClip';
import { BUTTON_HOST_TAG, isTypingKey } from '../pageKeyGuard';

const STYLE = `
  .explain-button {
    position: fixed;
    display: none;
    z-index: 2147483647;
    box-sizing: border-box;
    height: 28px;
    min-width: 28px;
    gap: 6px;
    padding: 0 12px;
    font-family: system-ui, sans-serif;
    font-size: 13px;
    font-weight: 600;
    line-height: 1;
    border: 1px solid var(--gl-control-border);
    border-radius: 999px;
    background: var(--gl-strong);
    color: var(--gl-strong-text);
    cursor: pointer;
    box-shadow: 0 2px 8px var(--gl-shadow);
  }
  .explain-button:hover {
    background: color-mix(in srgb, var(--gl-strong) 85%, var(--gl-surface));
  }
  .explain-button:focus-visible {
    outline: 2px solid var(--gl-strong);
    outline-offset: 2px;
  }
  .explain-button.visible {
    display: inline-flex;
    align-items: center;
  }
  .explain-button svg {
    flex: none;
  }
`;

/** The selection the button is shown for: its range (kept as a copy) and its rect when it was read. */
export interface ButtonSelection {
  range: Range;
  rect: Rect;
}

export interface ExplainButtonHandle {
  show(selection: ButtonSelection, theme: ThemeName): void;
  hide(): void;
  /** The shadow host, so selections inside our own UI can be ignored. */
  hostElement(): HTMLElement | null;
  /** For `__glossCoverage()`: what covers the current selection's lines and the spots tried; null with no selection. */
  diagnose(): CoverageReport | null;
}

export interface ExplainButtonOptions {
  /** The site's selection chips on screen now (the adapter's reader, made safe by createChipReader). */
  chips?: () => readonly Rect[];
  /** The conversation the selection is in (the adapter's transcript root): what is NOT the site's composer or header. */
  container?: () => Element | null;
  /**
   * Round P: for a site whose chip arrives late, the areas it may take (from the selection's first and last
   * line). Its presence also asks for the selection's own row first. Read at every placement. A reader that
   * throws gives no areas.
   */
  predictChips?: (selection: {
    firstLine: Rect;
    lastLine: Rect;
  }) => readonly Rect[];
  /** Once per page load, the first time a root is used: a lazy structure-only hint (called at once; the caller decides whether to print it, behind the debug toggle). */
  rootHint?: (describe: () => string) => void;
}

/** What `__glossCoverage()` prints: structure only (tag names, attribute NAMES, positions, numbers), never page text. */
export interface CoverageReport {
  root: { source: 'transcript root' | 'scroller fallback' | 'none'; element: ElementShape | null };
  lines: { rect: Rect; hidden: boolean; samples: SampleReport[] }[];
  spotsTried: { left: number; top: number; verdict: string; samples?: SampleReport[] }[];
  chosen: ButtonSpot | 'hidden';
  styleReads: number;
}
export interface ElementShape {
  tag: string;
  attributes: string[];
  position?: string;
}
export interface SampleReport {
  x: number;
  y: number;
  covered: boolean;
  reason: string;
  top: ElementShape | null;
  sticky: ElementShape | null;
}
const shapeOf = (el: Element | null, position?: string): ElementShape | null =>
  el ? { tag: el.localName, attributes: [...el.attributes].map((a) => a.name), ...(position ? { position } : {}) } : null;
const sampleOf = (x: number, y: number, v: CoverVerdict): SampleReport => ({
  x,
  y,
  covered: v.covered,
  reason: v.reason,
  top: shapeOf(v.top),
  sticky: shapeOf(v.sticky, v.sticky ? getComputedStyle(v.sticky).position : undefined),
});

/**
 * One structure-only line about the root (debug, once per page load): its tag and attribute names, and how
 * many elements in it are position fixed or sticky and taller than 40 px (a hint that a composer lives inside).
 * Scans at most 4000 elements.
 */
export function describeRoot(root: Element): string {
  let tall = 0;
  let scanned = 0;
  try {
    for (const el of root.querySelectorAll('*')) {
      if (++scanned > 4000) break;
      const position = getComputedStyle(el).position;
      if ((position === 'fixed' || position === 'sticky') && el.getBoundingClientRect().height > 40) tall++;
    }
  } catch {
    /* a hint only */
  }
  const attrs = [...root.attributes].map((a) => a.name).join(' ');
  return `[gloss-ai] button coverage root: <${root.localName}> attributes [${attrs}]; ${tall} fixed or sticky element(s) taller than 40 px inside it${tall ? ' (a composer may live in the root)' : ''}.`;
}

/**
 * Where the button is, relative to the nearer side of the selection's box (so a scroll carries it along and a
 * box that changes height by a pixel does not move it): below the box it is `dy` under the bottom, else `dy`
 * from the top; `dx` from the left edge, or from the right edge when the spot is on the box's right half.
 */
interface KeptOffset {
  x: 'left' | 'right';
  y: 'top' | 'bottom';
  dx: number;
  dy: number;
}
function offsetOf(spot: ButtonSpot, rect: Rect): KeptOffset {
  const x = spot.left > (rect.left + rect.right) / 2 ? 'right' : 'left';
  const y = spot.top >= rect.bottom ? 'bottom' : 'top';
  return { x, y, dx: spot.left - rect[x], dy: spot.top - rect[y] };
}

/** Two ranges over exactly the same boundaries (false when it cannot tell). */
function sameRange(a: Range, b: Range): boolean {
  try {
    return (
      typeof a.compareBoundaryPoints === 'function' &&
      a.compareBoundaryPoints(Range.START_TO_START, b) === 0 &&
      a.compareBoundaryPoints(Range.END_TO_END, b) === 0
    );
  } catch {
    return false;
  }
}

/** The button's size before it was ever measured (28 px tall; the mark, a gap and "Explain"). */
const FALLBACK_SIZE = { width: 92, height: 28 };

export async function createExplainButton(
  ctx: ContentScriptContext,
  onClick: () => void,
  options: ExplainButtonOptions = {},
): Promise<ExplainButtonHandle> {
  let buttonEl: HTMLButtonElement | null = null;
  let hostEl: HTMLElement | null = null;
  const chips = options.chips ?? (() => []);
  const conversation = options.container ?? (() => null);

  const ui = await createShadowRootUi(ctx, {
    name: BUTTON_HOST_TAG, // 'highlight-explainer-button', never renamed (CLAUDE.md); the page-world guard finds it by it
    position: 'inline',
    anchor: 'body',
    css: `${themeCss()}\n${STYLE}`,
    onMount(container, shadow) {
      hostEl = shadow.host as HTMLElement;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'explain-button';
      button.setAttribute('data-theme', 'light');
      // The mark is decoration: the accessible name stays "Explain".
      const mark = glossMark(16);
      mark.setAttribute('aria-hidden', 'true');
      mark.setAttribute('focusable', 'false');
      button.append(mark, 'Explain');
      // Without this, the browser collapses the page's text selection on mousedown
      // (because the button sits outside the selected range), which would wipe the
      // selection before the click handler below ever runs.
      button.addEventListener('mousedown', (event) => event.preventDefault());
      // Space and Enter are the button's activation keys: kept from the page's bubble-path listeners (claude.ai
      // has one that types into its composer and ignores defaultPrevented), never prevented, so they still click.
      button.addEventListener('keydown', (event) => {
        if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
      });
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        onClick();
      });
      container.append(button);
      buttonEl = button;
    },
  });
  ui.mount();

  /**
   * The conversation holding the range: the adapter's root if it holds the selection, else the OUTERMOST
   * scroller that does (round 6: the innermost would be a code block, making all text around it "covered").
   */
  function containerFor(range: Range): { element: Element | null; source: 'transcript root' | 'scroller fallback' | 'none' } {
    try {
      const root = conversation();
      if (root?.contains(range.startContainer)) return { element: root, source: 'transcript root' };
      const scrollers = scrollingAncestors(range.startContainer);
      const outer = scrollers[scrollers.length - 1] ?? null;
      return { element: outer, source: outer ? 'scroller fallback' : 'none' };
    } catch {
      return { element: null, source: 'none' };
    }
  }

  /** The selection shown for, while the button is shown (also while it waits off screen). */
  let kept: { range: Range; rect: Rect; offset: KeptOffset | null; scrollers: Element[]; windowScrolls: boolean; container: Element | null; containerSource: 'transcript root' | 'scroller fallback' | 'none' } | null = null;
  let size = FALLBACK_SIZE;
  let hinted = false;
  let frame: number | null = null;
  let stopWatching: (() => void) | null = null;

  /** Places it from the kept range now; `first` (a show) may fall back to the rect the selection had. */
  function place(first: boolean): void {
    if (!buttonEl || !kept) return;
    if (kept.range.collapsed || !kept.range.startContainer.isConnected) {
      hide(); // M1: it can never be placed again; the next selection shows it anew
      return;
    }
    const read = readAnchor(kept.range, null);
    const anchor = read ?? (first ? { rect: kept.rect, lastLine: kept.rect } : null);
    const viewport = viewportSize(document, window);
    // What all the scrollers show (bands[0]), then wider ones for placing the button (M5, fix round 2).
    const bands = nestedBands(kept.scrollers);
    const band = bands[0] ?? null;
    // When the window scrolls the page, it is the outermost scroller: the last band (fix round 3, I2).
    if (kept.windowScrolls && bands.length) bands.push({ top: 0, bottom: viewport.height });
    if (!anchor || whereIs(anchor.rect, viewport) !== 'on' || outsideBand(anchor.rect, band)) {
      // Off screen (the window or its scroller's visible area) or no size: hidden, back when it can be placed.
      buttonEl.classList.remove('visible');
      return;
    }
    // Fix round 5: lines hidden behind the site's composer or header are not there; none left: hidden.
    const lines = read ? selectedLines(kept.range) : [];
    const container = kept.container?.isConnected ? kept.container : null;
    const { coveredAt } = createCoverage({ container, viewport, ownHosts: [hostEl], startNode: kept.range.startContainer });
    const shown = (lines.length ? lines : [anchor.rect]).filter((l) => !lineCovered(l, coveredAt, viewport));
    if (!shown.length) {
      buttonEl.classList.remove('visible');
      return;
    }
    const hasHidden = shown.length < Math.max(lines.length, 1);
    buttonEl.classList.add('visible');
    // Its real size: offsetWidth rounds a fractional width (Chromium: 90.25 → 90), which put the spot left
    // of the last row 0.25 px inside the gap to the words (fix round 4).
    const measured = typeof buttonEl.getBoundingClientRect === 'function' ? buttonEl.getBoundingClientRect() : null;
    const width = measured?.width || buttonEl.offsetWidth;
    const height = measured?.height || buttonEl.offsetHeight;
    if (typeof width === 'number' && width > 0 && typeof height === 'number' && height > 0) size = { width, height };
    // Fix round 4 (M8): the words as line rects, so a spot beside the last line can be judged. Fix round 5:
    // only the lines that show; the box and last line then follow them.
    const words = visibleWords(anchor, lines, shown, hasHidden);
    const spot = placeExplainButton(words, chips(), viewport, size, bands, coveredAt, undefined, extrasFor(anchor.rect, words));
    if (!spot) {
      kept.offset = null;
      buttonEl.classList.remove('visible'); // no room for it in what shows (M6): hidden, not drawn over the site
      return;
    }
    kept.offset = offsetOf(spot, anchor.rect);
    buttonEl.style.top = `${spot.top}px`;
    buttonEl.style.left = `${spot.left}px`;
  }

  /** The adapter's predicted chip areas, the row preference and the spot to keep (its offset moved with the selection). */
  function extrasFor(reference: Rect, words: { rect: Rect; lastLine: Rect; lines: Rect[] }): PlacementExtras {
    const extras: PlacementExtras = {};
    if (options.predictChips) {
      extras.preferRow = true;
      try {
        const predicted = options.predictChips({ firstLine: words.lines[0] ?? words.rect, lastLine: words.lastLine });
        if (Array.isArray(predicted)) extras.predicted = predicted;
      } catch {
        /* a prediction only moves the button */
      }
    }
    if (kept?.offset) extras.current = { left: reference[kept.offset.x] + kept.offset.dx, top: reference[kept.offset.y] + kept.offset.dy };
    return extras;
  }

  /** The words the button is placed against: all of them, or (some hidden) the visible lines and their box. */
  function visibleWords(
    anchor: { rect: Rect; lastLine: Rect },
    lines: Rect[],
    shown: Rect[],
    hasHidden: boolean,
  ): { rect: Rect; lastLine: Rect; lines: Rect[] } {
    if (!hasHidden) return { ...anchor, lines };
    return {
      rect: {
        top: Math.min(...shown.map((l) => l.top)),
        bottom: Math.max(...shown.map((l) => l.bottom)),
        left: Math.min(...shown.map((l) => l.left)),
        right: Math.max(...shown.map((l) => l.right)),
      },
      lastLine: shown[shown.length - 1]!,
      lines: shown,
    };
  }

  /** The same decisions as place(), recorded (structure only). Never moves the button. */
  function diagnose(): CoverageReport | null {
    if (!kept || kept.range.collapsed || !kept.range.startContainer.isConnected) return null;
    const read = readAnchor(kept.range, null);
    const anchor = read ?? { rect: kept.rect, lastLine: kept.rect };
    const viewport = viewportSize(document, window);
    const container = kept.container?.isConnected ? kept.container : null;
    const cov = createCoverage({ container, viewport, ownHosts: [hostEl], startNode: kept.range.startContainer });
    const bands = nestedBands(kept.scrollers);
    if (kept.windowScrolls && bands.length) bands.push({ top: 0, bottom: viewport.height });
    const lines = read ? selectedLines(kept.range) : [];
    const all = lines.length ? lines : [anchor.rect];
    const sampleAt = (x: number, y: number): SampleReport => sampleOf(x, y, cov.classify(x, y));
    const lineReports = all.map((l) => {
      const y = (l.top + l.bottom) / 2;
      const xs = [(l.left + l.right) / 2, l.left + 1, l.right - 1].map((x) => Math.max(0, Math.min(x, viewport.width - 1)));
      return { rect: { ...l }, hidden: lineCovered(l, cov.coveredAt, viewport), samples: xs.map((x) => sampleAt(x, y)) };
    });
    const shown = all.filter((_, i) => !lineReports[i]!.hidden);
    const spotsTried: CoverageReport['spotsTried'] = [];
    let chosen: CoverageReport['chosen'] = 'hidden';
    if (shown.length) {
      const words = visibleWords(anchor, lines, shown, shown.length < all.length);
      chosen =
        placeExplainButton(words, chips(), viewport, size, bands, cov.coveredAt, (spot, verdict) => {
          const entry: CoverageReport['spotsTried'][number] = { left: spot.left, top: spot.top, verdict };
          if (verdict === 'covered by the site') {
            const l = spot.left + 1;
            const r = spot.left + size.width - 1;
            const t = spot.top + 1;
            const b = spot.top + size.height - 1;
            entry.samples = [
              [spot.left + size.width / 2, spot.top + size.height / 2],
              [l, t],
              [r, t],
              [l, b],
              [r, b],
            ].map(([x, y]) => sampleAt(x!, y!));
          }
          spotsTried.push(entry);
        }, extrasFor(anchor.rect, words)) ?? 'hidden';
    }
    return {
      root: { source: kept.containerSource, element: shapeOf(kept.container) },
      lines: lineReports,
      spotsTried,
      chosen,
      styleReads: cov.styleReads(),
    };
  }

  /** At most once per frame. */
  function schedule(): void {
    if (frame !== null) return;
    frame = window.requestAnimationFrame(() => {
      frame = null;
      place(false);
    });
  }

  /** While it is shown: a page mutation, a scroll anywhere, a resize or a zoom places it again. */
  function watch(): () => void {
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class'] });
    // A zoom change fires the window's resize; a pinch zoom only the visual viewport's.
    const viewport = window.visualViewport ?? null;
    window.addEventListener('resize', schedule);
    viewport?.addEventListener('resize', schedule);
    document.addEventListener('scroll', schedule, { capture: true, passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      viewport?.removeEventListener('resize', schedule);
      document.removeEventListener('scroll', schedule, { capture: true });
      if (frame !== null) window.cancelAnimationFrame(frame);
      frame = null;
    };
  }

  function hide(): void {
    kept = null;
    stopWatching?.();
    stopWatching = null;
    buttonEl?.classList.remove('visible');
  }

  // Escape hides the button (live check B10: on the Gemini app it did not). Listened for on window in
  // the CAPTURE phase, which runs before every page listener except a window-capture one the page
  // registered before us (we load at document_idle), so a site that stops Escape on its way down
  // can't hide it from us. Only hides: no preventDefault, no stopPropagation, the selection is left alone, and the
  // page still gets its Escape. Skipped while an IME is composing (Escape cancels the composition).
  // Task 12: a hide, so no scroll or mutation brings it back; the next selection change or reshow does.
  //
  // Task 16c (live check V12-U7c): a typing key or "/" pressed with focus on the button is ours and never
  // the page's: prevented and stopped here, before every document and bubble listener (on claude.ai one on
  // the bubble path typed a character pressed on our popup into its composer, ignoring preventDefault;
  // ChatGPT's window capture listener, which comes before this one, is the page-world guard's,
  // `content/pageKeyGuard.ts`). The button has no letter or "/" behaviour, so nothing of ours is lost.
  // Space and Enter (its click), Escape (above) and Tab are not typing keys and are left as they were.
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && !event.isComposing) {
      hide();
      return;
    }
    if (onButton(event) && isTypingKey(event)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };
  // Any keypress on the button is kept from the page too (the popup's 16a pattern: ChatGPT has a window
  // keypress listener that focuses its composer when focus is not editable). Only stopped, never
  // prevented, so the button's own Enter and Space still click it.
  const onKeyPress = (event: KeyboardEvent): void => {
    if (onButton(event)) event.stopImmediatePropagation();
  };
  /** The key's target (the focused element) is in our button's host. */
  function onButton(event: Event): boolean {
    return hostEl !== null && event.composedPath().includes(hostEl);
  }
  // index.ts creates the button before the popup, so this listener runs before the popup's `onSlash`: a key
  // taken here never reaches it and does not reset the popup's "/" latch (harmless: a stray "/" keyup from the popup stays ours).
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keypress', onKeyPress, true);
  ctx.onInvalidated?.(() => {
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('keypress', onKeyPress, true);
    hide();
  });

  return {
    show(selection: ButtonSelection, theme: ThemeName) {
      if (!buttonEl) return;
      buttonEl.setAttribute('data-theme', theme);
      const { top, bottom, left, right } = selection.rect;
      const range = selection.range.cloneRange();
      const found = containerFor(range); // once per selection: an adapter's root lookup is not a pure getter
      // Looked up once per selection (M2), not per frame.
      // M9 (fix round 4): the window counts as a scroller only with more room to scroll than the button is tall.
      const same = kept !== null && sameRange(kept.range, range); // the same words again: keep its spot
      kept = {
        range,
        rect: { top, bottom, left, right },
        offset: same ? kept!.offset : null,
        scrollers: scrollingAncestors(range.startContainer),
        windowScrolls: windowScrolls(document, undefined, size.height),
        container: found.element,
        containerSource: found.source,
      };
      if (found.element && !hinted && options.rootHint) {
        hinted = true;
        const root = found.element;
        options.rootHint(() => describeRoot(root));
      }
      stopWatching ??= watch();
      place(true);
    },
    hide,
    hostElement: () => hostEl,
    diagnose,
  };
}
