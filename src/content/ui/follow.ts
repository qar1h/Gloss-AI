// What a scroll (or a resize or zoom) does to the popup (v12 Task 10, plan section 4; D3 A with the
// spec's "moved stays put"). Pure: the anchor read now, the window, the popup's state in; an action out.
// popup.ts listens for the scrolls and carries the action out (PopupHandle.reposition).
//
// | State                              | Highlight on screen          | Highlight off screen                    |
// |------------------------------------|------------------------------|-----------------------------------------|
// | fresh (nothing typed, not moved)   | follows, keeps its side      | closes                                  |
// | kept (typed or asked, not moved)   | follows                      | docks to the edge it went off           |
// | moved (dragged or moved by keys)   | stays put                    | stays put                               |
// | sheet (< 480 px)                   | stays docked                 | stays docked                            |
//
// - Off screen: the whole highlight is above the window's top edge or below its bottom edge. A highlight
//   cut by an edge is on screen. Only the vertical counts: the chats scroll vertically, and a placement
//   keeps the popup inside the window sideways anyway.
// - A null anchor (the range collapsed or left the page and could not be found again, anchor.ts) or one
//   with no size counts as off screen, never as a jump to (0, 0). A kept popup then docks (controller
//   ruling, Task 10 fix round 1, M2): to the edge the highlight was last seen going off, else the edge
//   nearer where it was last seen (`lastKnown`), else the top.
// - A kept or moved popup is never closed by a scroll (Review Focus 1).

import { placePopup, type Placement, type PopupAnchor, type PopupChrome, type Rect } from './placement';
import type { PopupSize } from './drag';

export interface FollowState {
  /** Something typed or asked (v10's sticky), or once moved (Task 10 ruling): never closed by a scroll. */
  kept: boolean;
  /** Dragged or moved by keys and not snapped back: stays put. */
  moved: boolean;
  /** Shown as the sheet (the window under 480 px wide): stays docked. */
  sheet: boolean;
  /** The side it is on, kept while following; null (a resize or zoom, or none yet): the D1 rules choose. */
  side: 'side' | 'below' | 'above' | null;
  /** Where the highlight was last read with a size (the popup's last anchor): where a lost one is docked by. */
  lastKnown?: Rect | null;
}

export type FollowAction =
  | { kind: 'place'; placement: Placement }
  | { kind: 'close' }
  | { kind: 'dock'; edge: 'top' | 'bottom' }
  | { kind: 'stay' };

const hasSize = (r: Rect): boolean => r.right - r.left > 0 || r.bottom - r.top > 0;

/** Where the highlight is now: on screen, off one edge, or unknown (null or no size). */
export function whereIs(rect: Rect | null, viewport: { height: number }): 'on' | 'top' | 'bottom' | 'unknown' {
  if (!rect || !hasSize(rect)) return 'unknown';
  if (rect.bottom <= 0) return 'top';
  if (rect.top >= viewport.height) return 'bottom';
  return 'on';
}

export function followAnchor(
  anchor: PopupAnchor | null,
  viewport: { width: number; height: number },
  state: FollowState,
  chrome: PopupChrome,
  size: PopupSize | null = null,
): FollowAction {
  if (state.moved || state.sheet) return { kind: 'stay' };
  const where = whereIs(anchor?.rect ?? null, viewport);
  if (where === 'on' && anchor) return { kind: 'place', placement: placePopup(anchor, viewport, chrome, size, state.side) };
  if (!state.kept) return { kind: 'close' };
  if (where === 'top' || where === 'bottom') return { kind: 'dock', edge: where };
  return { kind: 'dock', edge: lostEdge(state.lastKnown ?? null, viewport) };
}

/** The edge a highlight that can't be found is docked to: the one it went off, else the nearer one. */
function lostEdge(last: Rect | null, viewport: { height: number }): 'top' | 'bottom' {
  const seen = whereIs(last, viewport);
  if (seen === 'top' || seen === 'bottom') return seen;
  if (!last || seen === 'unknown') return 'top';
  return (last.top + last.bottom) / 2 > viewport.height / 2 ? 'bottom' : 'top';
}
