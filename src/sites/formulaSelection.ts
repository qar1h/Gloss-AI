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

/** The nodes from the root down to `node`, inclusive. */
function pathTo(node: Node): Node[] {
  const path: Node[] = [];
  for (let n: Node | null = node; n; n = n.parentNode) path.unshift(n);
  return path;
}

/**
 * Whether `a` comes before `b` in document order (an ancestor before its descendants). Worked out from
 * the two paths to the root instead of `compareDocumentPosition`, which linkedom (the test DOM) gets
 * wrong for nodes at different depths. Same answer as the browser's for every pair of nodes in one tree.
 */
function precedes(a: Node, b: Node): boolean {
  if (a === b) return false;
  const pa = pathTo(a);
  const pb = pathTo(b);
  let i = 0;
  while (i < pa.length && i < pb.length && pa[i] === pb[i]) i++;
  if (i === pa.length) return true; // a is an ancestor of b
  if (i === pb.length) return false; // b is an ancestor of a
  const siblings = Array.from(pa[i]!.parentNode!.childNodes);
  return siblings.indexOf(pa[i] as ChildNode) < siblings.indexOf(pb[i] as ChildNode);
}

/**
 * Where two DOM boundary points sit: negative when (aNode, aOffset) is before (bNode, bOffset), 0 when
 * they are the same point, positive when after (the DOM spec's "position of a boundary point").
 */
export function comparePoints(aNode: Node, aOffset: number, bNode: Node, bOffset: number): number {
  if (aNode === bNode) return aOffset - bOffset;
  if (aNode.contains(bNode)) {
    let child: Node = bNode;
    while (child.parentNode !== aNode) child = child.parentNode!;
    return aOffset <= Array.from(aNode.childNodes).indexOf(child as ChildNode) ? -1 : 1;
  }
  if (bNode.contains(aNode)) return -comparePoints(bNode, bOffset, aNode, aOffset);
  return precedes(aNode, bNode) ? -1 : 1;
}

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
    ? texts.findIndex((t) => t === ref || ref.contains(t) || precedes(ref, t))
    : texts.findIndex((t) => !container.contains(t) && precedes(container, t));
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
      ? t === ref || ref.contains(t) || precedes(t, ref)
      : !container.contains(t) && precedes(t, container);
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
