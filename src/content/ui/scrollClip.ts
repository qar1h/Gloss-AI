// The selection's nearest scrolling container (v12 Task 12 fix round 1, M2). The chat sites scroll the
// conversation inside a box between their header and their composer, so words scrolled out of that box
// are hidden although their rect is still inside the window. The Explain button hides then, rather than
// drawing over the site's header or composer. Generic: no site selector, only computed overflow and
// whether the box actually scrolls. Only ever decides whether our button shows.

export interface Band {
  top: number;
  bottom: number;
}

const SCROLLS = new Set(['auto', 'scroll', 'overlay']);

/**
 * The nearest ancestor of `node` whose overflow-y lets it scroll and whose content is taller than it,
 * or null (the window scrolls, or the lookup failed). The root element and <body> are left to the
 * window check.
 */
export function nearestScroller(
  node: Node,
  styleOf: (el: Element) => CSSStyleDeclaration = (el) => getComputedStyle(el),
): Element | null {
  try {
    const root = typeof document !== 'undefined' ? document : null;
    let el: Element | null = node.nodeType === 1 ? (node as Element) : (node.parentElement ?? null);
    while (el && el !== root?.documentElement && el !== root?.body) {
      if (SCROLLS.has(styleOf(el).overflowY) && el.scrollHeight > el.clientHeight) return el;
      el = el.parentElement;
    }
  } catch {
    // Only the look depends on it: no scroller, the window check alone.
  }
  return null;
}

/** The part of `scroller` that shows its content now (below its top border, its client height), or null. */
export function scrollerArea(scroller: Element | null): Band | null {
  if (!scroller || !scroller.isConnected) return null;
  const rect = scroller.getBoundingClientRect();
  const top = rect.top + (scroller.clientTop || 0);
  const height = scroller.clientHeight;
  if (!(height > 0)) return null;
  return { top, bottom: top + height };
}

/** The words lie wholly above or below the scroller's visible area (cut by an edge counts as inside). */
export function outsideScroller(rect: Band, area: Band | null): boolean {
  if (!area) return false;
  return rect.bottom <= area.top || rect.top >= area.bottom;
}
