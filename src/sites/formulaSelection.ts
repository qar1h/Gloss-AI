// Which formula a selection is "of", for the highlight sent to the Gemini API. A browser's
// selection text of a rendered formula is its glyphs in layout order: highlighting the quadratic
// formula on ChatGPT sent "x= \n2a\n−b± \nb \n2\n −4ac" (seen live 2026-12-12), while the
// paragraph and the message carried its TeX. When all of the selected text that is not whitespace
// lies inside ONE formula (a selection inside it, or one that covers it exactly), the adapter sends
// that formula's source instead, written as its reader writes it, so the highlight is also found
// inside the paragraph. Anything else (a word outside, two formulas) keeps the selection's own
// text. Pure: the site says what a formula is (`formulaOf`); this only walks the selection.

/** The parts of a DOM Range this needs (a browser Range has them all). */
export interface SelectionBoundaries {
  startContainer: Node;
  startOffset: number;
  endContainer: Node;
  endOffset: number;
  commonAncestorContainer: Node;
}

const TEXT_NODE = 3;
const FOLLOWING = 4; // Node.DOCUMENT_POSITION_FOLLOWING
const PRECEDING = 2; // Node.DOCUMENT_POSITION_PRECEDING

function textNodesIn(root: Node): Text[] {
  if (root.nodeType === TEXT_NODE) return [root as Text];
  const doc = root.ownerDocument;
  if (!doc) return [];
  const out: Text[] = [];
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text);
  return out;
}

/** The first text node at or after a boundary, and the offset in it where the selection starts. */
function startOf(texts: Text[], container: Node, offset: number): { i: number; at: number } | null {
  if (container.nodeType === TEXT_NODE) {
    const i = texts.indexOf(container as Text);
    return i === -1 ? null : { i, at: offset };
  }
  const ref = container.childNodes[offset];
  const i = ref
    ? texts.findIndex((t) => t === ref || ref.contains(t) || (ref.compareDocumentPosition(t) & FOLLOWING) !== 0)
    : texts.findIndex((t) => !container.contains(t) && (container.compareDocumentPosition(t) & FOLLOWING) !== 0);
  return i === -1 ? null : { i, at: 0 };
}

/** The last text node at or before a boundary, and the offset in it where the selection ends. */
function endOf(texts: Text[], container: Node, offset: number): { i: number; at: number } | null {
  if (container.nodeType === TEXT_NODE) {
    const i = texts.indexOf(container as Text);
    return i === -1 ? null : { i, at: offset };
  }
  const ref = offset > 0 ? container.childNodes[offset - 1] : null;
  let i = -1;
  texts.forEach((t, k) => {
    const before = ref
      ? t === ref || ref.contains(t) || (ref.compareDocumentPosition(t) & PRECEDING) !== 0
      : !container.contains(t) && (container.compareDocumentPosition(t) & PRECEDING) !== 0;
    if (before) i = k;
  });
  return i === -1 ? null : { i, at: texts[i]!.data.length };
}

/** The selected part of each text node, in document order. Empty for a partial stand-in Range. */
export function selectedText(range: SelectionBoundaries): { node: Text; text: string }[] {
  if (!range.startContainer || !range.endContainer || !range.commonAncestorContainer) return [];
  const texts = textNodesIn(range.commonAncestorContainer);
  const start = startOf(texts, range.startContainer, range.startOffset);
  const end = endOf(texts, range.endContainer, range.endOffset);
  if (!start || !end || start.i > end.i) return [];
  const out: { node: Text; text: string }[] = [];
  for (let i = start.i; i <= end.i; i++) {
    const node = texts[i]!;
    out.push({ node, text: node.data.slice(i === start.i ? start.at : 0, i === end.i ? end.at : node.data.length) });
  }
  return out;
}

/** The one formula that holds all of the selection's non-whitespace text, or null. */
export function formulaSelected(range: SelectionBoundaries, formulaOf: (node: Node) => Element | null): Element | null {
  // A browser Range always has these; anything else (a partial stand-in) is "no formula", not a crash.
  if (!range.startContainer || !range.endContainer || !range.commonAncestorContainer) return null;
  let found: Element | null = null;
  for (const { node, text } of selectedText(range)) {
    if (!text.trim()) continue;
    const formula = formulaOf(node);
    if (!formula || (found && formula !== found)) return null;
    found = formula;
  }
  return found;
}
