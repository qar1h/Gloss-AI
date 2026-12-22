// The selection's vertically scrolling containers (v12 Task 12 fix rounds 1 and 2, M2, I1, M5). The chat
// sites scroll the conversation inside a box between their header and their composer, so words scrolled
// out of that box are hidden although their rect is still inside the window; an inner block that scrolls
// (code with a max-height) can hide them the same way. The Explain button hides then, rather than drawing
// over the site's header or composer. Generic: no site selector, only computed overflow and whether the
// box really scrolls. Only ever decides whether, and where, our button shows.

export interface Band {
  top: number;
  bottom: number;
}

/** overflow-y values that scroll. A box with only overflow-x set computes overflow-y to `auto` as well. */
const SCROLLS = new Set(['auto', 'scroll']);
/**
 * More than this much to scroll counts as a scroller. Sub-pixel heights make a sideways-only block
 * (a `pre` with overflow-x: auto) report 1 px more content than room at many device scales and zooms
 * (fix round 2, I1, measured in Chromium at 0.9 to 1.75).
 */
const ROUNDING = 1;

/**
 * Every ancestor of `node` (from itself if it is an element) that scrolls vertically: overflow-y auto
 * or scroll AND more than 1 px to scroll. Nearest first. The root element and <body> are left to the
 * window check. A failed lookup gives none. Looked up once per selection; only their rects are read later.
 */
export function scrollingAncestors(
  node: Node,
  styleOf: (el: Element) => CSSStyleDeclaration = (el) => getComputedStyle(el),
): Element[] {
  const found: Element[] = [];
  try {
    const root = typeof document !== 'undefined' ? document : null;
    let el: Element | null = node.nodeType === 1 ? (node as Element) : (node.parentElement ?? null);
    while (el && el !== root?.documentElement && el !== root?.body) {
      if (SCROLLS.has(styleOf(el).overflowY) && el.scrollHeight - el.clientHeight > ROUNDING) found.push(el);
      el = el.parentElement;
    }
  } catch {
    return []; // only the look depends on it: the window check alone
  }
  return found;
}

/**
 * What all of `scrollers` show now: the intersection of their client areas (below the top border, as
 * tall as the client height, no scrollbar). Ones that left the page or have no height are skipped; none
 * left gives null. An empty intersection has bottom ≤ top, so every word is outside it.
 */
export function visibleBand(scrollers: readonly Element[]): Band | null {
  let band: Band | null = null;
  for (const scroller of scrollers) {
    if (!scroller.isConnected) continue;
    const height = scroller.clientHeight;
    if (!(height > 0)) continue;
    const top = scroller.getBoundingClientRect().top + (scroller.clientTop || 0);
    const bottom = top + height;
    band = band ? { top: Math.max(band.top, top), bottom: Math.min(band.bottom, bottom) } : { top, bottom };
  }
  return band;
}

/**
 * For placing the button: what shows of all `scrollers`, then of all but the nearest, and so on up to the
 * outermost alone (each one that left the page or has no height skipped). The button takes a spot in the
 * tightest band that has one, so a small inner code box never forces it onto the selected words, and it
 * never leaves what the outermost scroller shows.
 */
export function nestedBands(scrollers: readonly Element[]): Band[] {
  // Each area read once, outermost first; then intersected from the outside in.
  const areas = scrollers.map((el) => visibleBand([el])).filter((b): b is Band => b !== null);
  const bands: Band[] = [];
  let acc: Band | null = null;
  for (let i = areas.length - 1; i >= 0; i--) {
    const a = areas[i]!;
    acc = acc ? { top: Math.max(acc.top, a.top), bottom: Math.min(acc.bottom, a.bottom) } : a;
    bands.unshift(acc);
  }
  return bands;
}

/**
 * The window scrolls the page (fix round 3, I2): the document is taller than the window by more than
 * `least` px (1 px of rounding at least; fix round 4, M9: the caller passes the button's height, so a
 * chat layout a few px taller than the window does not count) and neither the root nor <body> hides its
 * overflow. Then the window is the outermost scroller: the last band for placing the button. On a chat
 * layout (the page fixed, the chat in its own box) it is not, so the button never leaves what the chat
 * box shows. A failed lookup: false.
 */
export function windowScrolls(
  doc: Document = document,
  styleOf: (el: Element) => CSSStyleDeclaration = (el) => getComputedStyle(el),
  least = ROUNDING,
): boolean {
  try {
    const root = doc.scrollingElement ?? doc.documentElement;
    if (!root || !(root.scrollHeight - root.clientHeight > Math.max(least, ROUNDING))) return false;
    for (const el of [doc.documentElement, doc.body]) {
      if (el && (styleOf(el).overflowY === 'hidden' || styleOf(el).overflowY === 'clip')) return false;
    }
    return true;
  } catch {
    return false;
  }
}

/** The words lie wholly above or below the band (cut by an edge counts as inside). */
export function outsideBand(rect: Band, band: Band | null): boolean {
  if (!band) return false;
  return band.bottom <= band.top || rect.bottom <= band.top || rect.top >= band.bottom;
}
