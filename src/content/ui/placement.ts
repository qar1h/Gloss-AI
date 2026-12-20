// Where the popup opens. Pure: the anchor's rects, the window's client size and the popup's measured
// chrome go in; a placement comes out.
//
// v10: below the highlight when there is room, else above it (anchored by its bottom edge, so a
// growing thread grows upward, away from the highlight), else an overlay at the top. Its height is
// capped to the room on the chosen side, so it is never off screen: a long thread scrolls inside it.
// That fixed a v1 bug (`top` clamped to `innerHeight - 40` opened a popup near the bottom of the
// screen almost entirely below it).
//
// v12 Task 8 (plan section 1; D1 C, D2 A/B; spec "Size, shape and text"):
// - 420 px wide; at most 60 % of the window's height, never more than 560 px.
// - D1 C (G2, 2026-12-19: the RIGHT side of an ANSWER only): beside the answer when the margin to the
//   right of the message's element is at least the popup's width + 2 × 8 px, level with the highlight.
//   There is no left option (it landed over ChatGPT's sidebar), and the anchor has a message rect only
//   for an assistant answer (a user bubble is narrow, so beside it would be inside the chat column).
//   Otherwise below the highlight's LAST line, or above it when below has less than the popup's minimum
//   height. With the reader's saved height (nit B): below only when below holds all of it, else the side
//   with more room.
// - D2: below 720 px the popup is 70 % of the window's width (never under 280), same rules; below
//   480 px it is a sheet the full width minus 8 px margins, at most 40 % of the window's height,
//   docked to the bottom, or to the top when the highlight is in the bottom half.
// - The minimum height is the measured chrome (header, footer) + MIN_THREAD_HEIGHT, so the footer is
//   never clipped and the thread always gets at least that much. Where the 60 % (or the sheet's 40 %)
//   is less than that minimum, the minimum wins, never past the window minus its margins.
// - The window size is the client size (viewportSize), which leaves out a page scrollbar.
// Re-placing (resize, zoom) and the click-time anchor are popup.ts's.

export const POPUP_WIDTH = 420;
export const MAX_HEIGHT_FRACTION = 0.6;
export const MAX_HEIGHT = 560;
/** Below this window width the popup is a fraction of it (D2 A). */
export const NARROW_WIDTH = 720;
export const NARROW_WIDTH_FRACTION = 0.7;
export const NARROW_MIN_WIDTH = 280;
/** Below this window width the popup is a sheet docked to an edge (D2 B). */
export const SHEET_WIDTH = 480;
export const SHEET_HEIGHT_FRACTION = 0.4;
/** Between the popup and the window's edges, and between the popup and the answer beside it. */
export const VIEWPORT_MARGIN = 8;
/** Between the highlight and a popup below or above it. */
export const ANCHOR_GAP = 6;
/** The thread always gets at least this much of the popup's height (plan section 1). */
export const MIN_THREAD_HEIGHT = 80;

/** A box on screen, in CSS px from the viewport's top left (a DOMRect fits). */
export interface Rect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** What the popup is placed by, read at click time (and again on a resize or zoom). */
export interface PopupAnchor {
  /** The whole selection. */
  rect: Rect;
  /** Its last line: a popup below opens under it. */
  lastLine: Rect;
  /** The ANSWER the highlight is in (the adapter's element), or null (a question, or none): the popup can't go beside it. */
  message: Rect | null;
}

export type PlacementMode = 'side' | 'below' | 'above' | 'sheet' | 'overlay';

export interface Placement {
  mode: PlacementMode;
  left: number;
  width: number;
  /** Set when the popup's top edge is fixed (side, below, a top sheet, the overlay); else null. */
  top: number | null;
  /** Distance from the viewport's bottom edge when its bottom edge is fixed (above, a bottom sheet, side near the bottom). */
  bottom: number | null;
  maxHeight: number;
}

/** The measured chrome: everything above the thread (header, quote line, borders) and below it (footer). */
export interface PopupChrome {
  header: number;
  /** The least the footer can be: a long context line in it counts as two lines (P13, fix round 1). */
  footer: number;
  /**
   * What that line would need on top of `footer` to show in full. The popup takes it where its side has the
   * room (its cap grows for it); it is never part of the minimum, so it never decides that a side has no
   * room: the line scrolls instead (popup.ts, fitFooter).
   */
  extra?: number;
}

/** The window's size without a page scrollbar: the root element's client size, else the inner size. */
export function viewportSize(
  doc: { documentElement: { clientWidth?: number; clientHeight?: number } | null },
  win: { innerWidth: number; innerHeight: number },
): { width: number; height: number } {
  const root = doc.documentElement;
  const width = root?.clientWidth;
  const height = root?.clientHeight;
  return {
    width: typeof width === 'number' && width > 0 ? width : win.innerWidth,
    height: typeof height === 'number' && height > 0 ? height : win.innerHeight,
  };
}

/** The popup's default width in a window this wide (not the sheet's). */
export function popupWidth(viewportWidth: number): number {
  const wanted = viewportWidth < NARROW_WIDTH ? Math.max(NARROW_MIN_WIDTH, Math.round(NARROW_WIDTH_FRACTION * viewportWidth)) : POPUP_WIDTH;
  return Math.max(0, Math.min(wanted, viewportWidth - 2 * VIEWPORT_MARGIN));
}

/** The width a popup placed in this window gets: the sheet's, the reader's (size), or the default; within the margins. */
export function placedWidth(viewportWidth: number, size: { width: number } | null): number {
  const room = Math.max(0, viewportWidth - 2 * VIEWPORT_MARGIN);
  if (viewportWidth < SHEET_WIDTH) return room;
  return size ? Math.min(size.width, room) : popupWidth(viewportWidth);
}

const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(value, max));

/**
 * The popup's height limits in this window with this chrome: `minHeight` (the chrome + MIN_THREAD_HEIGHT,
 * never past the window minus its margins) and `cap`, `fraction` of the window's height up to `limit`,
 * never under `fullHeight` (the minimum with the context line in full; the footer is never clipped), never
 * past the window minus its margins. Also what a moved popup is held to (Task 9).
 */
export function heightLimits(
  viewport: { width: number; height: number },
  chrome: PopupChrome,
  fraction: number = MAX_HEIGHT_FRACTION,
  limit: number = MAX_HEIGHT,
): { minHeight: number; fullHeight: number; cap: number } {
  /** The most any popup can be: the window minus its margins. */
  const room = Math.max(0, viewport.height - 2 * VIEWPORT_MARGIN);
  const minHeight = Math.min(room, chrome.header + chrome.footer + MIN_THREAD_HEIGHT);
  const fullHeight = Math.min(room, minHeight + (chrome.extra ?? 0));
  return { minHeight, fullHeight, cap: Math.min(room, Math.max(fullHeight, Math.min(limit, fraction * viewport.height))) };
}

/**
 * Where the popup opens. With `size` (Task 9: the size the reader set with the corner, remembered; plan
 * conflict 12 as changed by the user 2026-12-19) the same D1 rules place it: that width, within the
 * window minus the margins, and that height as its MAXIMUM height (a short answer stays short), never
 * under the chrome + MIN_THREAD_HEIGHT (the footer is never clipped) and never past the window minus the
 * margins. Clamping is for this placement only; the size given is not changed. A sheet ignores it.
 *
 * With `keep` (Task 10: a popup following its highlight on a scroll keeps its side, spec "no lag"; G3 fix
 * round 1: also when its own chrome grows), a
 * popup below or above its highlight stays on that side while that side has the popup's minimum height,
 * so a scroll never flips it; when it doesn't, the D1 rules choose as usual. Beside the answer needs no
 * help: a vertical scroll doesn't change the margin beside the message.
 */
export function placePopup(
  anchor: PopupAnchor,
  viewport: { width: number; height: number },
  chrome: PopupChrome,
  size: { width: number; height: number } | null = null,
  keep: PlacementMode | null = null,
): Placement {
  const m = VIEWPORT_MARGIN;
  const { minHeight, fullHeight } = heightLimits(viewport, chrome);
  /** The reader's height as the cap, held between the minimum and the room. */
  const userCap = size ? Math.min(Math.max(0, viewport.height - 2 * m), Math.max(size.height, fullHeight)) : null;
  const capped = (fraction: number, limit: number): number => userCap ?? heightLimits(viewport, chrome, fraction, limit).cap;

  if (viewport.width < SHEET_WIDTH) {
    const centre = (anchor.rect.top + anchor.rect.bottom) / 2;
    const atTop = centre > viewport.height / 2; // the highlight is in the bottom half: dock to the top
    return {
      mode: 'sheet',
      left: m,
      width: placedWidth(viewport.width, size),
      top: atTop ? m : null,
      bottom: atTop ? null : m,
      maxHeight: heightLimits(viewport, chrome, SHEET_HEIGHT_FRACTION, Infinity).cap,
    };
  }

  const width = placedWidth(viewport.width, size);
  const cap = capped(MAX_HEIGHT_FRACTION, MAX_HEIGHT);
  const left = clamp(anchor.rect.left, m, viewport.width - width - m);

  // Below the highlight's last line, or above it (anchored by its bottom edge), when that side has the minimum.
  const below = (): Placement | null => {
    // Clamped to the viewport, so a highlight that runs off screen still gets an on-screen popup.
    const belowTop = Math.max(m, anchor.lastLine.bottom + ANCHOR_GAP);
    const roomBelow = viewport.height - m - belowTop;
    return roomBelow >= minHeight ? { mode: 'below', left, width, top: belowTop, bottom: null, maxHeight: Math.min(cap, roomBelow) } : null;
  };
  const above = (): Placement | null => {
    const aboveEdge = Math.min(viewport.height - m, anchor.rect.top - ANCHOR_GAP);
    const roomAbove = aboveEdge - m;
    return roomAbove >= minHeight
      ? { mode: 'above', left, width, top: null, bottom: viewport.height - aboveEdge, maxHeight: Math.min(cap, roomAbove) }
      : null;
  };

  const kept = keep === 'below' ? below() : keep === 'above' ? above() : null;
  if (kept) return kept;

  // D1 C (G2: the right side only): beside the answer, when the margin to its right holds the popup and
  // 8 px either side. The anchor carries a message rect for an answer only (anchorRects.ts).
  const message = anchor.message;
  if (message) {
    const needed = width + 2 * m;
    const sideLeft = viewport.width - message.right >= needed ? message.right + m : null;
    if (sideLeft !== null) {
      const top = Math.max(m, anchor.rect.top);
      if (viewport.height - m - top >= cap) return { mode: 'side', left: sideLeft, width, top, bottom: null, maxHeight: cap };
      // Near the bottom: its bottom edge level with the highlight's, growing upward, kept on screen.
      const edge = Math.min(viewport.height - m, Math.max(anchor.rect.bottom, m + cap));
      return { mode: 'side', left: sideLeft, width, top: null, bottom: viewport.height - edge, maxHeight: cap };
    }
  }

  if (userCap !== null) {
    // G2 (nit B): with the reader's height in force, below only when it holds all of it; else the side
    // with more room (of those with the minimum). Ties go below.
    const b = below();
    const a = above();
    if (b && b.maxHeight >= userCap) return b;
    if (a && b) return a.maxHeight > b.maxHeight ? a : b;
    const only = b ?? a;
    if (only) return only;
  } else {
    const next = below() ?? above();
    if (next) return next;
  }
  // Neither side has the minimum (a selection taller than the screen, or a very short window). It lies over
  // the page, so it never grows for a long context line (`extra`), which is at its least there (fitFooter).
  const least = heightLimits(viewport, { header: chrome.header, footer: chrome.footer });
  const maxHeight = size ? Math.min(Math.max(0, viewport.height - 2 * m), Math.max(size.height, least.minHeight)) : least.cap;
  return { mode: 'overlay', left, width, top: m, bottom: null, maxHeight };
}
