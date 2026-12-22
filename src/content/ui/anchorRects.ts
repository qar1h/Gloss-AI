// Reads the popup's anchor (placement.ts) from the page: the selection's rect, its last line, and the
// rect of the message it is in. Used at click time and again on a scroll, a resize or a zoom (the
// highlight's screen rect changes with each; Task 10 reads it through anchor.ts's re-anchoring). The
// message element is the one the site adapter returned for the highlight, so no selector lives here.
// Generic Web Platform calls only.

import type { PopupAnchor, Rect } from './placement';

const plain = (r: Rect): Rect => ({ top: r.top, bottom: r.bottom, left: r.left, right: r.right });
const hasSize = (r: { width?: number; height?: number; top: number; bottom: number; left: number; right: number }): boolean =>
  (r.width ?? r.right - r.left) > 0 || (r.height ?? r.bottom - r.top) > 0;

/**
 * The element the popup may sit beside (G2): the message's element for an assistant ANSWER, else null.
 * A user's bubble is narrow, so "beside" it would be inside the chat column. The role comes from the
 * adapter's SiteMessage, so no selector lives here. The click-time anchor (index.ts) and every later read
 * (anchor.ts `anchorReader`) pass the message rect's element through this one rule.
 */
export function besideElement(message: { role: 'user' | 'assistant'; element: Element } | null): Element | null {
  return message && message.role === 'assistant' ? message.element : null;
}

/**
 * The anchor as it is now, or null when the range can no longer place anything (collapsed, its text
 * gone from the page, or no size): since Task 10 that counts as off screen (follow.ts; anchor.ts tries
 * to find the highlight again first). A message element that left the page gives no message rect (the
 * popup then goes below or above, never beside a stale box).
 */
export function readAnchor(range: Range, message: Element | null): PopupAnchor | null {
  if (range.collapsed || !range.startContainer.isConnected) return null;
  const rect = range.getBoundingClientRect();
  if (!hasSize(rect)) return null;
  const lines = selectedLines(range);
  const last = lines.at(-1) ?? rect;
  return {
    rect: plain(rect),
    lastLine: plain(last),
    message: message?.isConnected ? plain(message.getBoundingClientRect()) : null,
  };
}

/** The selection's line rects (getClientRects, the ones with a size), in order: its words, line by line. */
export function selectedLines(range: Range): Rect[] {
  return [...range.getClientRects()].filter(hasSize).map(plain);
}
