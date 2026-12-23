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
 * Whether the node at the end of path `pa` comes before the node at the end of path `pb` in document
 * order (an ancestor before its descendants). Worked out from the two paths to the root instead of
 * `compareDocumentPosition`, which linkedom (the test DOM) gets wrong for nodes at different depths.
 * Same answer as the browser's for every pair of nodes in one tree. Callers that compare one node
 * with many compute its path once. Nodes with no common root (not in one tree) are not ordered: false.
 */
function precedes(pa: Node[], pb: Node[]): boolean {
  if (pa[0] !== pb[0]) return false;
  let i = 0;
  while (i < pa.length && i < pb.length && pa[i] === pb[i]) i++;
  if (i === pa.length && i === pb.length) return false; // the same node
  if (i === pa.length) return true; // a is an ancestor of b
  if (i === pb.length) return false; // b is an ancestor of a
  const siblings = Array.from(pa[i]!.parentNode!.childNodes);
  return siblings.indexOf(pa[i] as ChildNode) < siblings.indexOf(pb[i] as ChildNode);
}

/**
 * Where two DOM boundary points sit: negative when (aNode, aOffset) is before (bNode, bOffset),
 * positive when after (the DOM spec's "position of a boundary point"). Zero only when both are the
 * same container at the same offset; two different containers are never reported as 0 (the same
 * place can be written two ways, as (parent, i) and as the start of child i). Points in different
 * trees are not ordered and compare as after.
 */
export function comparePoints(aNode: Node, aOffset: number, bNode: Node, bOffset: number): number {
  if (aNode === bNode) return aOffset - bOffset;
  if (aNode.contains(bNode)) {
    let child: Node = bNode;
    while (child.parentNode !== aNode) child = child.parentNode!;
    return aOffset <= Array.from(aNode.childNodes).indexOf(child as ChildNode) ? -1 : 1;
  }
  if (bNode.contains(aNode)) return -comparePoints(bNode, bOffset, aNode, aOffset);
  return precedes(pathTo(aNode), pathTo(bNode)) ? -1 : 1;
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
  const from = pathTo(ref ?? container); // once, not per text node
  const i = ref
    ? texts.findIndex((t) => t === ref || ref.contains(t) || precedes(from, pathTo(t)))
    : texts.findIndex((t) => !container.contains(t) && precedes(from, pathTo(t)));
  return i === -1 ? null : { i, at: 0 };
}

/** The last text node at or before a boundary, and the offset in it where the selection ends. */
function endOf(texts: Text[], container: Node, offset: number): { i: number; at: number } | null {
  if (container.nodeType === TEXT_NODE) {
    const i = texts.indexOf(container as Text);
    return i === -1 ? null : { i, at: offset };
  }
  const ref = offset > 0 ? container.childNodes[offset - 1] : null;
  const to = pathTo(ref ?? container); // once, not per text node
  let i = -1;
  texts.forEach((t, k) => {
    const before = ref
      ? t === ref || ref.contains(t) || precedes(pathTo(t), to)
      : !container.contains(t) && precedes(pathTo(t), to);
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

export interface MixedOptions {
  /**
   * A selector for the part of a formula that is drawn (KaTeX's `.katex-html`, the Gemini app's
   * `[aria-hidden="true"]`). A formula holds its source (MathML, TeX) before the glyphs, so a drag that
   * starts at its first glyph never selects the source copies: only the glyphs count towards "whole".
   * A formula that is only partly selected keeps only its selected glyphs; its source copies are dropped.
   * Default: every text node of the formula.
   */
  glyphs?: string;
  /** True for a text node the site's reader leaves out (a citation pill): its text is dropped. */
  leaveOut?: (node: Text) => boolean;
  /**
   * A selector for code: text inside it keeps its whitespace (indentation, line breaks) exactly. Outside
   * it, whitespace runs become one space.
   */
  verbatim?: string;
  /**
   * A selector for the lines of code that are lines even when empty (CodeMirror's `.cm-line`, whose blank
   * line holds a `<br>` and no text node): each one lying wholly inside the selection, between two pieces
   * of text, is kept as a blank line. Blank lines between ordinary blocks stay collapsed.
   */
  blankLines?: string;
  /**
   * A selector for a spacer that stands where code is not on the page (CodeMirror's `.cm-gap`), and the
   * marker line written where one lies between two selected pieces, so partial code never reads as whole.
   */
  gaps?: { selector: string; marker: string };
  /** Return the cleaned text even when nothing was dropped or rewritten (for a paragraph, not a highlight). */
  force?: boolean;
}

const NON_TEXT = 'style, script, noscript, template';
const BLOCKS = 'p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, td, th, tr, div, br';
const ROW = 'tr';
const CELL = 'td, th';

/**
 * What goes between the text of cell `from` and the text of a later cell `to` of the same row: one ' | '
 * per column step, so an empty cell between them keeps its slot ("A |  | C" stays three columns, as the
 * readers write a row). One ' | ' when the two are not cells of one row.
 */
export function cellSeparator(from: Element, to: Element): string {
  const row = from.parentElement;
  const cells = row && row === to.parentElement ? Array.from(row.children).filter((c) => /^(td|th)$/i.test(c.tagName)) : [];
  const steps = cells.indexOf(to) - cells.indexOf(from);
  return ' | '.repeat(cells.includes(from) && steps > 1 ? steps : 1);
}

/**
 * Whether a selection runs across cells of ONE table row: its common ancestor is the row itself (or a
 * part of it between the cells), not a cell. Such a selection is written as the cleaned row on every site
 * (v12 Task 15c fix 2, the controller's ruling): cells joined with ' | ', whole formulas as TeX, an empty
 * middle cell keeping its slot. The browser's own text has tabs between the cells and, for a formula, all
 * its copies. A selection inside one cell is inside one block and keeps the browser's text.
 */
export function acrossCellsOfOneRow(range: SelectionBoundaries): boolean {
  const common = range.commonAncestorContainer;
  if (!common) return false;
  const el = common.nodeType === 1 ? (common as Element) : common.parentElement;
  return el?.closest('tr, td, th')?.tagName.toLowerCase() === 'tr';
}

/**
 * The selected text with each WHOLE formula written once as its source (`formulaSource`, the way the
 * site's reader writes it into the message: `$…$`, `$$…$$`), so the highlight is found inside the
 * paragraph and the message. A formula is whole when every text node of its drawn part is selected in
 * full; a part of one keeps its selected glyphs raw (a guess at which part was meant is no better), and
 * none of its hidden copies (`glyphs`: only the drawn part counts). Text in
 * style/script/noscript/template is skipped, and text the reader leaves out (`leaveOut`) is dropped and
 * leaves a word boundary.
 *
 * It keeps the selection's lines, as claude.ai's and the Gemini app's cleaning do: one line per block,
 * and the whitespace of code (`verbatim`) untouched; only prose whitespace runs become one space. A table
 * row is one line, its cells joined with ' | ' as the readers write a row. Left-out text never starts or
 * ends a line (a pill can be a <div> in the middle of a sentence). So apart from the pill text and the
 * formulas, a selection reads as it did. Null when no whole formula was written and nothing was left
 * out: the selection's own text is then right.
 */
export function highlightWithFormulas(
  range: SelectionBoundaries,
  formulaOf: (node: Node) => Element | null,
  formulaSource: (formula: Element) => string,
  options: MixedOptions = {},
): string | null {
  const pieces = selectedText(range);
  if (pieces.length === 0) return null;
  const whole = new Set<Node>(pieces.filter((p) => p.text === p.node.data).map((p) => p.node));
  const fullyCovered = (formula: Element): boolean => {
    const part = (options.glyphs ? formula.querySelector(options.glyphs) : null) ?? formula;
    const walker = formula.ownerDocument.createTreeWalker(part, 4 /* NodeFilter.SHOW_TEXT */);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n.textContent ?? '').trim() && !whole.has(n)) return false;
    return true;
  };
  const blanksAfter = new Map<number, string[]>();
  if (options.blankLines || options.gaps) {
    const root = range.commonAncestorContainer;
    const scope = root.nodeType === 1 ? (root as Element) : root.parentElement;
    const piecePaths = pieces.map((p) => pathTo(p.node));
    for (const el of Array.from(scope?.querySelectorAll([options.blankLines, options.gaps?.selector].filter(Boolean).join(', ')) ?? [])) {
      if ((el.textContent ?? '').trim() || el.closest(NON_TEXT)) continue;
      const isGap = options.gaps ? el.matches(options.gaps.selector) : false;
      const at = pathTo(el);
      let last = -1;
      piecePaths.forEach((pp, k) => {
        if (precedes(pp, at)) last = k;
      });
      if (last >= 0 && last < pieces.length - 1) blanksAfter.set(last, [...(blanksAfter.get(last) ?? []), isGap ? options.gaps!.marker : '']);
    }
  }
  const written = new Set<Element>();
  const lines: string[] = [];
  let line = '';
  let code = false; // the current line is code: its whitespace is kept
  let changed = false;
  let block: Element | null | undefined;
  let row: Element | null = null; // the table row the current line is, if any
  let cell: Element | null = null; // and the cell its last text came from
  const endLine = () => {
    // Code: its whitespace kept, but not the blank lines a <pre>'s text can start with (as the readers trim code).
    const text = code ? line.replace(/^(?:[ \t]*\n)+/, '').replace(/\s+$/, '') : line.replace(/\s+/g, ' ').trim();
    if (text.trim() || code) lines.push(text);
    line = '';
    row = null;
    cell = null;
  };
  for (const [k, { node, text }] of pieces.entries()) {
    const blanks = blanksAfter.get(k - 1) ?? [];
    if (blanks.length > 0) {
      endLine();
      for (const b of blanks) {
        lines.push(b);
        if (b) changed = true; // a gap marker is text the browser's own selection does not have
      }
      block = undefined; // the next piece starts a line without closing another
    }
    if (node.parentElement?.closest(NON_TEXT)) continue;
    // Left out before any line is judged: a pill (a <div> mid-sentence) or a code header is no line of its own.
    if (options.leaveOut?.(node)) {
      if (text.trim()) changed = true;
      line += ' ';
      continue;
    }
    const here = node.parentElement?.closest(BLOCKS) ?? null;
    const hereRow = node.parentElement?.closest(ROW) ?? null;
    // Another block ends the line, except another cell (or the space between cells) of the same row.
    if (block !== undefined && here !== block && !(hereRow && hereRow === row)) endLine();
    block = here;
    const inCode = options.verbatim ? node.parentElement?.closest(options.verbatim) != null : false;
    if (inCode !== code) {
      if (line.trim()) endLine();
      else line = ''; // only the space a left-out part leaves: not the start of a code line
    }
    code = inCode;
    row = hereRow;
    let piece = text;
    const formula = formulaOf(node);
    if (formula && fullyCovered(formula)) {
      changed = true;
      if (written.has(formula)) continue;
      written.add(formula);
      piece = formulaSource(formula);
    } else if (formula && options.glyphs && !node.parentElement?.closest(options.glyphs)) {
      // A part of a formula is only its selected glyphs: never also its hidden MathML or TeX copy, which
      // would write it two or three times (failure-mode item 8; claude.ts and the Gemini app do the same).
      if (text.trim()) changed = true;
      continue;
    }
    if (hereRow && piece.trim()) {
      const hereCell = node.parentElement?.closest(CELL) ?? null;
      if (cell && hereCell && hereCell !== cell) line += cellSeparator(cell, hereCell);
      if (hereCell) cell = hereCell;
    }
    line += piece;
  }
  endLine();
  const cleaned = lines.join('\n').trim();
  return (changed || options.force) && cleaned ? cleaned : null;
}

/**
 * A selection with an end inside a part the site's reader leaves out (`leftOut`: a part a click there is
 * refused for, such as the Gemini app's code the model ran), moved onto the readable text it also holds
 * (`readable`): the start to the first such text node, the end to the last (v12 Task 15c fix 1). The click
 * asks the site about the selection's START, so a drag from "Show code" into the next paragraph was refused
 * with the ran-code reason although the paragraph's words were selected too. A part's reason is for a
 * selection that lies wholly inside it: with nothing readable selected, `range` is returned as it is.
 * Text in style/script/noscript/template and whitespace never count as readable. `range` is never
 * changed: the result is it, or a changed copy. The highlight is still cleaned from the range the user
 * made (readFocal.ts), so this only decides which message is explained and its <paragraph>.
 */
export function trimToReadable(range: Range, leftOut: (node: Node) => boolean, readable: (node: Text) => boolean): Range {
  if (!range.startContainer || !range.endContainer || !range.commonAncestorContainer) return range;
  const startOut = leftOut(range.startContainer);
  const endOut = leftOut(range.endContainer);
  if (!startOut && !endOut) return range;
  const kept = selectedText(range).filter((p) => p.text.trim() && !p.node.parentElement?.closest(NON_TEXT) && !leftOut(p.node) && readable(p.node));
  const first = kept[0];
  const last = kept[kept.length - 1];
  if (!first || !last) return range; // wholly inside the part: its reason
  const adjusted = range.cloneRange();
  if (startOut) adjusted.setStart(first.node, first.node === range.startContainer ? range.startOffset : 0);
  if (endOut) adjusted.setEnd(last.node, last.node === range.endContainer ? range.endOffset : last.node.data.length);
  return adjusted;
}

/**
 * The text of `range` that lies outside `words` (a copy of it with an end moved, by trimToReadable),
 * not counting whitespace and text in style/script/noscript/template: what a moved end skipped over. A
 * site uses it to refuse a move that would skip text it does not know (the v12 spacer fix).
 */
export function skippedText(range: Range, words: Range): Text[] {
  const pieces = selectedText(range);
  const movedStart = words.startContainer !== range.startContainer || words.startOffset !== range.startOffset;
  const movedEnd = words.endContainer !== range.endContainer || words.endOffset !== range.endOffset;
  const from = movedStart ? pieces.findIndex((p) => p.node === words.startContainer) : 0;
  const to = movedEnd ? pieces.findIndex((p) => p.node === words.endContainer) : pieces.length - 1;
  return [...pieces.slice(0, Math.max(from, 0)), ...pieces.slice(to + 1)]
    .filter((p) => p.text.trim() && !p.node.parentElement?.closest(NON_TEXT))
    .map((p) => p.node);
}

/**
 * The highlight (or quote) of a selection that a site's adjustSelection may have moved off a point beside
 * its messages (the v12 spacer fix): the site's own reading (`read`) of `words`, the words the selection
 * reaches, so it is exactly what a selection starting (ending) on them gives. When that reading is null
 * (the words need no cleaning, so the caller uses the browser's own selection text): null too when the move
 * skipped no text (the browser's text is then the words' text plus whitespace, which the caller trims),
 * else `fallback(words)`, because the browser's text carries the skipped text (a hidden role heading, a
 * timestamp). `words` is `range` itself when nothing moved.
 */
export function highlightAfterMove(range: Range, words: Range, read: (r: Range) => string | null, fallback: (words: Range) => string | null): string | null {
  const text = read(words);
  if (text !== null || words === range) return text;
  return skippedText(range, words).length > 0 ? fallback(words) : null;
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
