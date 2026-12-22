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
// Everything is let go when it hides. It never scrolls the page or touches the selection.

import type { ContentScriptContext } from 'wxt/utils/content-script-context';
import { glossMark } from './mark';
import { themeCss, type ThemeName } from './theme';
import { readAnchor, selectedLines } from './anchorRects';
import { placeExplainButton } from './buttonPlacement';
import { createCoveredAt, lineCovered } from './coverage';
import { whereIs } from './follow';
import { viewportSize, type Rect } from './placement';
import { nestedBands, outsideBand, scrollingAncestors, windowScrolls } from './scrollClip';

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
}

export interface ExplainButtonOptions {
  /** The site's selection chips on screen now (the adapter's reader, made safe by createChipReader). */
  chips?: () => readonly Rect[];
  /** The conversation the selection is in (the adapter's transcript root): what is NOT the site's composer or header. */
  container?: () => Element | null;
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
    name: 'highlight-explainer-button',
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
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        onClick();
      });
      container.append(button);
      buttonEl = button;
    },
  });
  ui.mount();

  /** The conversation holding the range: the adapter's root if it does, else the nearest scroller. */
  function containerFor(range: Range): Element | null {
    try {
      const root = conversation();
      if (root?.contains(range.startContainer)) return root;
      return scrollingAncestors(range.startContainer)[0] ?? null;
    } catch {
      return null;
    }
  }

  /** The selection shown for, while the button is shown (also while it waits off screen). */
  let kept: { range: Range; rect: Rect; scrollers: Element[]; windowScrolls: boolean; container: Element | null } | null = null;
  let size = FALLBACK_SIZE;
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
    const coveredAt = createCoveredAt({ container, viewport, ownHosts: [hostEl] });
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
    const words = hasHidden
      ? {
          rect: {
            top: Math.min(...shown.map((l) => l.top)),
            bottom: Math.max(...shown.map((l) => l.bottom)),
            left: Math.min(...shown.map((l) => l.left)),
            right: Math.max(...shown.map((l) => l.right)),
          },
          lastLine: shown[shown.length - 1]!,
          lines: shown,
        }
      : { ...anchor, lines };
    const spot = placeExplainButton(words, chips(), viewport, size, bands, coveredAt);
    if (!spot) {
      buttonEl.classList.remove('visible'); // no room for it in what shows (M6): hidden, not drawn over the site
      return;
    }
    buttonEl.style.top = `${spot.top}px`;
    buttonEl.style.left = `${spot.left}px`;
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
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && !event.isComposing) hide();
  };
  window.addEventListener('keydown', onKeyDown, true);
  ctx.onInvalidated?.(() => {
    window.removeEventListener('keydown', onKeyDown, true);
    hide();
  });

  return {
    show(selection: ButtonSelection, theme: ThemeName) {
      if (!buttonEl) return;
      buttonEl.setAttribute('data-theme', theme);
      const { top, bottom, left, right } = selection.rect;
      const range = selection.range.cloneRange();
      // Looked up once per selection (M2), not per frame.
      // M9 (fix round 4): the window counts as a scroller only with more room to scroll than the button is tall.
      kept = {
        range,
        rect: { top, bottom, left, right },
        scrollers: scrollingAncestors(range.startContainer),
        windowScrolls: windowScrolls(document, undefined, size.height),
        container: containerFor(range),
      };
      stopWatching ??= watch();
      place(true);
    },
    hide,
    hostElement: () => hostEl,
  };
}
