// What is drawn on top of a point (v12 Task 12 fix round 5, live check B5 and item 2). The chat sites draw
// their composer and header OVER the conversation's scroll box (sticky, fixed or absolute), so words under
// them still lie inside every scroll band (scrollClip.ts) and a spot on the composer looks free. The
// browser knows what is on top: document.elementsFromPoint. A point is COVERED when the first element
// there (ours skipped) is neither inside the selection's own conversation container nor an ancestor of
// it (the page background beside the chat column). No site selector: the container comes from the adapter.
//
// Round 6: a fixed or sticky element on top also covers, so a composer that lives INSIDE the root is caught.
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
  /** Where the selection starts: an element that contains it never counts as covering (round 6). */
  startNode?: Node | null;
  /** The hit test (default `document.elementsFromPoint`); injectable for tests. */
  elementsAt?: (x: number, y: number) => readonly Element[] | null | undefined;
  /** An element's computed `position` (default getComputedStyle); injectable for tests. */
  positionOf?: (el: Element) => string;
}

/** Why a point is, or is not, covered (for `__glossCoverage()`: structure only). */
export type CoverReason =
  | 'covered: outside the conversation'
  | 'covered: fixed or sticky element'
  | 'free'
  | 'free: nothing on top, or no hit test'
  | 'free: no conversation container'
  | 'free: outside the window';

export interface CoverVerdict {
  covered: boolean;
  reason: CoverReason;
  /** The element on top (our own skipped), when there is one. */
  top: Element | null;
  /** The fixed or sticky element that covers, when that is the reason. */
  sticky: Element | null;
}

export interface Coverage {
  coveredAt: CoveredAt;
  classify: (x: number, y: number) => CoverVerdict;
  /** getComputedStyle reads made so far (each element once per placement). */
  styleReads: () => number;
}

/**
 * A coverage lookup for ONE placement: each point is asked once, each element's position read once.
 * Points outside the window are never covered (the window check owns those). A point is covered when
 * the element on top (ours skipped) is outside the conversation container (and not an ancestor of it),
 * OR it, or an ancestor of it below the container, is position fixed or sticky and does not contain
 * the selection's start (round 6: a composer or header inside the container, or a sticky code header).
 */
export function createCoverage(options: CoverageOptions): Coverage {
  const { container, viewport } = options;
  const extra = (options.ownHosts ?? []).filter((h): h is Element => !!h);
  const start = options.startNode ?? null;
  const elementsAt =
    options.elementsAt ?? ((x: number, y: number) => (typeof document !== 'undefined' ? document.elementsFromPoint(x, y) : null));
  const positions = new Map<Element, string>();
  let reads = 0;
  const positionOf =
    options.positionOf ??
    ((el: Element) => {
      reads++;
      return getComputedStyle(el).position;
    });
  const position = (el: Element): string => {
    let p = positions.get(el);
    if (p === undefined) {
      p = positionOf(el);
      positions.set(el, p);
    }
    return p;
  };
  const isOwn = (el: Element): boolean => OWN_TAGS.has(el.localName) || extra.includes(el);
  const free = (reason: CoverReason, top: Element | null = null): CoverVerdict => ({ covered: false, reason, top, sticky: null });
  const ask = (x: number, y: number): CoverVerdict => {
    if (!container) return free('free: no conversation container');
    try {
      const top = (elementsAt(x, y) ?? []).find((el) => !isOwn(el));
      if (!top) return free('free: nothing on top, or no hit test');
      if (top.contains(container)) return free('free', top); // page background beside the chat column
      if (!container.contains(top)) return { covered: true, reason: 'covered: outside the conversation', top, sticky: null };
      // Inside the conversation: a fixed or sticky element on top covers, unless it holds the selection.
      // Walking up stops at the first element that holds the selection (everything above holds it too).
      for (let el: Element | null = top; el && el !== container; el = el.parentElement) {
        if (start && el.contains(start)) break;
        const p = position(el);
        if (p === 'fixed' || p === 'sticky') return { covered: true, reason: 'covered: fixed or sticky element', top, sticky: el };
      }
      return free('free', top);
    } catch {
      return free('free: nothing on top, or no hit test'); // no hit test, or it failed: today's behaviour
    }
  };
  const memo = new Map<string, CoverVerdict>();
  const classify = (x: number, y: number): CoverVerdict => {
    if (!(x >= 0 && x < viewport.width && y >= 0 && y < viewport.height)) return free('free: outside the window');
    const key = `${x},${y}`;
    let v = memo.get(key);
    if (!v) {
      v = ask(x, y);
      memo.set(key, v);
    }
    return v;
  };
  return { coveredAt: (x, y) => classify(x, y).covered, classify, styleReads: () => reads };
}

/** The point lookup alone (see createCoverage). */
export function createCoveredAt(options: CoverageOptions): CoveredAt {
  return createCoverage(options).coveredAt;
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
