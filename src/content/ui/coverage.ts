// What is drawn on top of a point (v12 Task 12 fix round 5, live check B5 and item 2). The chat sites draw
// their composer and header OVER the conversation's scroll box (sticky, fixed or absolute), so words under
// them still lie inside every scroll band (scrollClip.ts) and a spot on the composer looks free. The
// browser knows what is on top: document.elementsFromPoint. A point is COVERED when the first element
// there (ours skipped) is neither inside the selection's own conversation container nor an ancestor of
// it (the page background beside the chat column). No site selector: the container comes from the adapter.
//
// Only ever decides whether, and where, our button shows, never content (CLAUDE.md, signals that may
// misfire): a lookup that fails or finds nothing means "not covered", which is today's behaviour.

import type { Rect } from './placement';

/** True when the point (viewport CSS px) is covered by something outside the conversation. */
export type CoveredAt = (x: number, y: number) => boolean;

/** Our own hosts (WXT names the tag after `name`): never "what the user sees there". */
const OWN_TAGS = new Set(['highlight-explainer-button', 'highlight-explainer-popup']);

export interface CoverageOptions {
  /** The conversation the selection is in; null means no way to tell, so nothing is covered. */
  container: Element | null;
  viewport: { width: number; height: number };
  /** More hosts to skip (the button's own host element, from the shadow root). */
  ownHosts?: readonly (Element | null)[];
  /** The hit test (default `document.elementsFromPoint`); injectable for tests. */
  elementsAt?: (x: number, y: number) => readonly Element[] | null | undefined;
}

/**
 * A coverage lookup for ONE placement: each point is asked once (a handful of calls in all). Points
 * outside the window are never covered (the window check owns those).
 */
export function createCoveredAt(options: CoverageOptions): CoveredAt {
  const { container, viewport } = options;
  const extra = (options.ownHosts ?? []).filter((h): h is Element => !!h);
  const elementsAt =
    options.elementsAt ?? ((x: number, y: number) => (typeof document !== 'undefined' ? document.elementsFromPoint(x, y) : null));
  const memo = new Map<string, boolean>();
  const isOwn = (el: Element): boolean => OWN_TAGS.has(el.localName) || extra.includes(el);
  const ask = (x: number, y: number): boolean => {
    if (!container) return false;
    try {
      const top = (elementsAt(x, y) ?? []).find((el) => !isOwn(el));
      if (!top) return false;
      return !(container.contains(top) || top.contains(container));
    } catch {
      return false; // no hit test, or it failed: today's behaviour
    }
  };
  return (x, y) => {
    if (!(x >= 0 && x < viewport.width && y >= 0 && y < viewport.height)) return false;
    const key = `${x},${y}`;
    let covered = memo.get(key);
    if (covered === undefined) {
      covered = ask(x, y);
      memo.set(key, covered);
    }
    return covered;
  };
}

/**
 * The words of `line` are hidden: every sample point (the middle, then the left and right ends, at
 * mid-height, kept inside the window sideways) is covered. Stops at the first free point.
 */
export function lineCovered(line: Rect, coveredAt: CoveredAt, viewport: { width: number; height: number }): boolean {
  const y = (line.top + line.bottom) / 2;
  const clampX = (x: number): number => Math.max(0, Math.min(x, viewport.width - 1));
  const xs = [(line.left + line.right) / 2, line.left + 1, line.right - 1].map(clampX);
  return xs.every((x) => coveredAt(x, y));
}

/** A spot for the button is blocked: any of its four corners (inset 1 px) or its centre is covered. */
export function boxCovered(box: Rect, coveredAt: CoveredAt): boolean {
  const l = box.left + 1;
  const r = box.right - 1;
  const t = box.top + 1;
  const b = box.bottom - 1;
  const points: [number, number][] = [
    [(box.left + box.right) / 2, (box.top + box.bottom) / 2],
    [l, t],
    [r, t],
    [l, b],
    [r, b],
  ];
  return points.some(([x, y]) => coveredAt(x, y));
}
