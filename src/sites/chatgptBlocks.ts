// ChatGPT message DOM -> typed blocks. All ChatGPT-specific selectors for message CONTENT live
// here and in chatgpt.ts; every one was read off the captured fixtures (fixtures/chatgpt-*.html).
//
// What the fixtures showed, and what this file does about it:
//  - An answer is a flat list of components (paragraphs, titles, lists, tables, display math,
//    code blocks, "box" cards), not a tree of <p>/<pre> like Claude's.
//  - Code is `[data-code-block]`, in four shapes: CodeMirror lines (.cm-line), <pre>, a bare
//    <code> in [data-code-block-source], and a header (`[data-markdown-copy="exclude"]`: language
//    label, Run, Copy) that must never reach the text.
//  - A web citation is a pill inside a popover trigger, mid-sentence; it is dropped (see POPOVER_TRIGGER).
//  - An interactive "learning block" widget is read as its formula plus a constant marker (see WIDGET).
//  - KaTeX puts every formula in the DOM three times (MathML text, a TeX annotation, a visual
//    copy). Plain textContent would triple every formula, so a formula is read once, as TeX.
//  - A table's cells are <p>s; read one by one they lose their rows. Each row becomes one block.
//  - A user message is one `.whitespace-pre-wrap` div of plain text (no <p>), line breaks included.
//
// Two rules keep text from being lost or glued, in shapes the fixtures do not contain:
//  - Text that sits directly beside block children (a bare "Intro" before a <p>) is kept, as a
//    paragraph of its own; inline elements around it (<b>, <a>, a formula) are part of that text.
//  - A block boundary is a word boundary: "<li>one</li><li>two</li>" is "one two", never "onetwo".
//    (The fixtures were pretty-printed and so always had whitespace there; a live page need not.)
//
// Nothing here changes the page: text is read from clones.

import type { Block } from '../rag/types';
import { withListMarker } from './listMarkers';
import { isNonText, readableText, stripNonText } from './nonText';

const CODE_BLOCK = '[data-code-block]';
/**
 * What this reader reads as CODE, whitespace and all: a code block (any of its shapes: CodeMirror lines,
 * a <pre>, a bare <code> in its source wrapper) and a <pre> anywhere (visit, visitNested). An inline
 * `<code>` in a sentence is NOT code here: it is part of its line, like <b> (INLINE_TAGS, isInline). For
 * the cleaned selection (chatgpt.ts, MIXED.verbatim), so it keeps whitespace exactly where the reader does.
 */
export const CODE_AREAS = `${CODE_BLOCK}, pre`;
const EXCLUDE = '[data-markdown-copy="exclude"]';
const TEX = 'annotation[encoding="application/x-tex"]';
const MATH_DISPLAY = '[data-d-component="math"]';
const STRUCTURAL = `p, h1, h2, h3, h4, h5, h6, ul, ol, table, pre, blockquote, ${CODE_BLOCK}, ${MATH_DISPLAY}`;
const NESTED = `ul, ol, table, pre, ${CODE_BLOCK}`;
const BLOCK_ANCESTORS = `${CODE_BLOCK}, pre, p, li, h1, h2, h3, h4, h5, h6, blockquote`;
const BLOCKISH = 'p, div, section, article, li, ul, ol, table, thead, tbody, tr, td, th, h1, h2, h3, h4, h5, h6, blockquote, pre, br';
// A web citation: a source-link pill ("Example Source+1") inside a popover trigger, in the middle of
// a sentence. Seen live 2026-12-05 (probe path: text < span < div[data-pill][data-d-component=badge]
// < span[data-d-component=box] < span[data-d-component=popover-trigger][role=button]); ChatGPT does
// NOT mark it [data-markdown-copy="exclude"]. It is a control, not answer text, so the whole trigger
// goes. Both parts are required: a pill alone is answer content in chatgpt-conversation.html ("Step
// 1 … Digit = 1" cards), and a popover trigger alone is also an ordinary link that is part of the
// sentence (chatgpt-citations.html: "…this independent source: <link title>", role=presentation).
const POPOVER_TRIGGER = '[data-d-component="popover-trigger"]';
const PILL = '[data-pill]';
function isCitation(el: Element): boolean {
  return el.matches(POPOVER_TRIGGER) && el.querySelector(PILL) !== null;
}
/** True for a text node inside a citation pill (the reader leaves it out). */
export function inCitation(node: Node): boolean {
  for (let el = node.parentElement?.closest(POPOVER_TRIGGER) ?? null; el; el = el.parentElement?.closest(POPOVER_TRIGGER) ?? null) {
    if (isCitation(el)) return true;
  }
  return false;
}
/** True for a text node in a code block's header chrome (language label, Run, Copy): the reader leaves it out. */
export function inExcludedChrome(node: Node): boolean {
  return node.parentElement?.closest(EXCLUDE) != null;
}
const INLINE_TAGS = /^(span|a|strong|b|em|i|u|s|code|sub|sup|mark|small|abbr|kbd|del|ins|time|label|font)$/i;

// An interactive widget in an answer (fixtures/chatgpt-code-math-table.html, 2026-12-08: a "learning
// block", `data-client-defined-widget="learning_block"`, type QUADRATIC_FORMULA, between "…using the
// quadratic formula:" and "Where:"). Its first row is the formula itself, which IS answer content and
// is static, so it is read (once, as display math). Everything else is not read:
//  - caption lines (`[data-learning-block-caption-line]`): "Positive discriminant: 2 real roots",
//    "b^2-4ac=1>0", "x_1=1, x_2=2", values for the CURRENT slider positions. Read, they would change
//    the message's text (a new hash, a re-index, a re-embed) on every slider drag, and send Gemini
//    whatever the sliders were left at as if the answer had said it;
//  - the sliders (`[data-input-selector-group]`, labels a, b, c), the chart (a canvas) and the buttons
//    ("Give feedback", Share).
// In its place goes one constant marker, so the text around it says a widget was there and the hash
// never depends on its state. Only this one learning type has been captured: one whose live parts
// carry other attributes would have their formulas read too (a re-index on change, never another
// chat's text); a new capture is the way to teach it.
// The anchor is the VALUE, not the attribute: in the same fixture every code block is also wrapped in
// `[data-client-defined-widget="code_block"]`, and must be read as code. Other kinds (none seen) are
// read as ordinary content, as before this rule, rather than dropped unseen.
const WIDGET = '[data-client-defined-widget="learning_block"]';
const WIDGET_LIVE_PARTS = '[data-learning-block-caption-line], [data-input-selector-group]';
export const WIDGET_PLACEHOLDER = '[an interactive widget is here; its controls and live values were not read]';

/** The formulas of a widget that are read: its own (not one in a caption line or a control). */
function widgetFormulas(widget: Element): Element[] {
  return Array.from(widget.querySelectorAll('.katex')).filter(
    (k) => !k.parentElement?.closest('.katex') && !k.closest(WIDGET_LIVE_PARTS),
  );
}

function pushWidget(widget: Element, out: Block[]): void {
  for (const k of widgetFormulas(widget)) push(out, 'paragraph', `$$${formulaOf(k)}$$`);
  push(out, 'paragraph', WIDGET_PLACEHOLDER);
}

/**
 * Where a node sits relative to an interactive widget: 'formula' inside one of its read formulas,
 * 'unread' anywhere else in a widget, null outside every widget.
 */
export function widgetPartAt(node: Node): 'formula' | 'unread' | null {
  const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
  const widget = el?.closest(WIDGET);
  if (!el || !widget) return null;
  return widgetFormulas(widget).some((k) => k.contains(el)) ? 'formula' : 'unread';
}

// A code block is a CodeMirror editor, and CodeMirror only renders the lines near the viewport. The
// rest of a long block is a `.cm-gap` spacer with an explicit height (seen live: every block stuck
// at 36 rendered lines had one gap, the complete 15- and 18-line blocks had none; and a block can
// have a gap on both sides of its rendered lines). Read as plain lines, such a block would be
// indexed as if it were the whole code, with half of it missing and nothing saying so, and its text
// would change whenever the page scrolled (a new hash, a re-embed of a different slice). So a
// windowed block is never read as code: it is one constant placeholder. The lines the user can see
// are still used as the paragraph around a highlight, with markers where the code runs off the page.
const GAP = '.cm-content .cm-gap';
export const PARTIAL_CODE_PLACEHOLDER = '[a code block here is not fully on the page, so its code was not read]';
export const CODE_ABOVE_NOT_ON_PAGE = '[… more code above is not on the page …]';
export const CODE_BELOW_NOT_ON_PAGE = '[… more code below is not on the page …]';
export const CODE_BETWEEN_NOT_ON_PAGE = '[… code not on the page …]';

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** True when CodeMirror has left part of this block unrendered. */
export function isWindowedCode(block: Element): boolean {
  return block.querySelector(GAP) !== null;
}

/**
 * True when a code block's code was NOT fully read: part of it is not rendered (a gap), or none of
 * it is (no lines, no <pre>, no <code>: an editor that has not drawn yet). Both become the same
 * placeholder, so both need the same note to the user.
 */
export function isUnreadCode(block: Element): boolean {
  return isWindowedCode(block) || codeOf(block) === '';
}

/** True when an answer contains a code block the answer will not have seen all of. */
export function hasUnreadCode(root: Element): boolean {
  return (root.matches(CODE_BLOCK) && isUnreadCode(root)) || Array.from(root.querySelectorAll(CODE_BLOCK)).some(isUnreadCode);
}

/** True when an answer contains a code block that is only partly on the page. */
export function hasWindowedCode(root: Element): boolean {
  return (root.matches(CODE_BLOCK) && isWindowedCode(root)) || Array.from(root.querySelectorAll(CODE_BLOCK)).some(isWindowedCode);
}

/** A formula's TeX source from the annotation KaTeX keeps; the MathML text if there is none. */
function formulaOf(el: Element): string {
  const tex = el.querySelector(TEX)?.textContent;
  if (tex && tex.trim()) return collapse(tex);
  const mathml = el.querySelector('.katex-mathml')?.textContent;
  return collapse(mathml ?? readableText(el));
}

/**
 * The text of `el` with formulas written once as $TeX$, interface chrome removed, a space at every
 * block boundary, and anything matching `removeSelector` (nested blocks that get their own entry)
 * left out.
 */
function textOf(el: Element, removeSelector = ''): string {
  if (el.matches('.katex')) return `$${formulaOf(el)}$`;
  const clone = el.cloneNode(true) as Element;
  const doc = el.ownerDocument;

  // Separators first, while the blocks are still there; removal then leaves a space, not a join.
  for (const block of Array.from(clone.querySelectorAll(BLOCKISH))) {
    block.parentNode?.insertBefore(doc.createTextNode(' '), block);
    block.parentNode?.insertBefore(doc.createTextNode(' '), block.nextSibling);
  }
  clone.querySelectorAll(EXCLUDE).forEach((n) => n.remove());
  stripNonText(clone);
  clone.querySelectorAll(POPOVER_TRIGGER).forEach((n) => {
    if (isCitation(n)) n.remove();
  });
  // A widget inside a block (unseen) is read as blocks of its own by visitNested, like a nested list.
  clone.querySelectorAll(WIDGET).forEach((n) => n.remove());
  if (removeSelector) clone.querySelectorAll(removeSelector).forEach((n) => n.remove());
  clone.querySelectorAll('.katex').forEach((k) => k.replaceWith(doc.createTextNode(` $${formulaOf(k)}$ `)));

  // The spaces added around a formula are for the words next to it; punctuation right after it
  // should stay attached ("$x$," not "$x$ ,").
  return collapse(clone.textContent ?? '').replace(/(\$) ([,.;:!?)\]])/g, '$1$2');
}

function normalizeCode(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+/, '').replace(/\s+$/, '');
}

/**
 * One CodeMirror line. A real line never contains a line break, so one inside it can only be
 * formatting: the captured fixtures were pretty-printed, which turned the spaces between tokens
 * into newlines plus indentation. Such a line is collapsed back to single spaces; a line without
 * one is kept verbatim, leading indentation included. (Whether the live DOM keeps indentation as
 * text in the line is checked live, not assumed from the fixtures.)
 */
function cmLineText(line: Element): string {
  const raw = (line.textContent ?? '').replace(/\r/g, '');
  return (raw.includes('\n') ? collapse(raw) : raw).replace(/\s+$/, '');
}

/** The outermost KaTeX formula a node is in, or null. */
export function formulaRootAt(node: Node): Element | null {
  const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
  let formula = el?.closest('.katex') ?? null;
  for (let outer = formula?.parentElement?.closest('.katex'); outer; outer = outer.parentElement?.closest('.katex')) formula = outer;
  return formula;
}

/**
 * A formula as the reader writes it in the message text: display math as `$$…$$`, a formula inside a
 * line as `$…$`. Both are wrapped in `[data-d-component=math]` (a <div> for display, a <span> inline,
 * chatgpt-code-math-table.html), so the test is the reader's own: the wrapper is read as a block
 * (visit, `$$`) unless it is inline (textOf, `$`). A widget's formula is `$$` (pushWidget).
 */
export function formulaSource(formula: Element): string {
  const wrapper = formula.closest(MATH_DISPLAY);
  const display = (wrapper !== null && !isInline(wrapper)) || formula.closest(WIDGET) !== null;
  return display ? `$$${formulaOf(formula)}$$` : `$${formulaOf(formula)}$`;
}

/** A code block's text, newlines and indentation intact, header excluded. */
function codeOf(block: Element): string {
  const lines = Array.from(block.querySelectorAll('.cm-content .cm-line'));
  if (lines.length > 0) return normalizeCode(lines.map(cmLineText).join('\n'));
  const pre = block.querySelector('pre');
  if (pre) return normalizeCode(readableText(pre));
  const code = block.querySelector('[data-code-block-source] code, code');
  return normalizeCode(code ? readableText(code) : '');
}

function push(out: Block[], type: Block['type'], text: string): void {
  if (text) out.push({ type, text });
}

/**
 * A code block as a block. Complete: its code. Windowed, or with nothing rendered yet: the constant
 * placeholder (as a paragraph, so it joins the prose around it instead of becoming a chunk of its
 * own). The text never depends on which lines happen to be rendered.
 */
function pushCode(block: Element, out: Block[]): void {
  if (isWindowedCode(block)) return push(out, 'paragraph', PARTIAL_CODE_PLACEHOLDER);
  const text = codeOf(block);
  if (text) out.push({ type: 'code', text });
  else push(out, 'paragraph', PARTIAL_CODE_PLACEHOLDER);
}

interface Run {
  lines: Element[];
  gapBefore: boolean;
  gapAfter: boolean;
}

/** The rendered lines of a windowed block, grouped into runs of adjacent lines, with where the gaps are. */
function runsOf(block: Element): Run[] {
  const runs: Run[] = [];
  const content = block.querySelector('.cm-content');
  if (!content) return runs;
  let current: Run | null = null;
  let gapSeen = false;
  for (const child of Array.from(content.children)) {
    if (child.matches('.cm-gap')) {
      if (current) current.gapAfter = true;
      current = null;
      gapSeen = true;
    } else if (child.matches('.cm-line')) {
      if (!current) {
        current = { lines: [], gapBefore: gapSeen, gapAfter: false };
        runs.push(current);
        gapSeen = false;
      }
      current.lines.push(child);
    }
  }
  return runs;
}

/**
 * The code a user can see around a highlight in a windowed block: the run of adjacent rendered lines
 * that holds the anchor, with a marker on each side where the code continues off the page. Lines on
 * either side of a gap are not adjacent in the file and are never joined. If the anchor is not in a
 * line, every run is returned, kept apart by a marker.
 */
function windowedRunText(block: Element, anchor?: Node): string {
  const runs = runsOf(block);
  const start = anchor ? (anchor.nodeType === 1 ? (anchor as Element) : anchor.parentElement) : null;
  const anchorLine = start?.closest('.cm-line') ?? null;
  const hit = anchorLine ? runs.find((r) => r.lines.includes(anchorLine)) : undefined;
  if (hit) {
    return [
      ...(hit.gapBefore ? [CODE_ABOVE_NOT_ON_PAGE] : []),
      ...hit.lines.map(cmLineText),
      ...(hit.gapAfter ? [CODE_BELOW_NOT_ON_PAGE] : []),
    ].join('\n');
  }
  const rows: string[] = [];
  runs.forEach((run, i) => {
    if (i === 0 && run.gapBefore) rows.push(CODE_ABOVE_NOT_ON_PAGE);
    if (i > 0) rows.push(CODE_BETWEEN_NOT_ON_PAGE);
    rows.push(...run.lines.map(cmLineText));
    if (i === runs.length - 1 && run.gapAfter) rows.push(CODE_BELOW_NOT_ON_PAGE);
  });
  return rows.join('\n');
}

function visitList(list: Element, out: Block[]): void {
  for (const li of Array.from(list.children)) {
    if (li.tagName.toLowerCase() !== 'li') continue;
    push(out, 'list-item', withListMarker(li, textOf(li, NESTED)));
    visitNested(li, out);
  }
}

/** Lists, tables and code blocks that sit inside another block, in order, through any wrappers. */
function visitNested(el: Element, out: Block[]): void {
  for (const child of Array.from(el.children)) {
    const tag = child.tagName.toLowerCase();
    if (child.matches(EXCLUDE) || isCitation(child) || isNonText(child)) continue;
    if (child.matches(WIDGET)) pushWidget(child, out);
    else if (tag === 'ul' || tag === 'ol') visitList(child, out);
    else if (child.matches(CODE_BLOCK)) pushCode(child, out);
    else if (tag === 'table') visitTable(child, out);
    else if (tag === 'pre') push(out, 'code', normalizeCode(readableText(child)));
    else if (child.querySelector(`${NESTED}, ${WIDGET}`)) visitNested(child, out);
  }
}

const TABLE_ROW = 'tr';

function cellsOf(row: Element): Element[] {
  return Array.from(row.children).filter((c) => /^(td|th)$/i.test(c.tagName));
}

/** A table row's block text: its cells joined with ' | ', '' when every cell is empty. */
function rowText(row: Element): string {
  const values = cellsOf(row).map((c) => textOf(c, 'table'));
  return values.some(Boolean) ? values.join(' | ').trim() : '';
}

function visitTable(table: Element, out: Block[]): void {
  for (const row of Array.from(table.querySelectorAll(TABLE_ROW))) {
    if (row.closest('table') !== table) continue; // a nested table's rows are read when we reach it
    push(out, 'list-item', rowText(row));
    for (const cell of cellsOf(row)) visitNested(cell, out);
  }
}

/**
 * The table row a node is in, or null: a row is one indexed block (visitTable), so the <paragraph> of a
 * selection in it is the row (Task 15b fix 5); across its cells the highlight is the cleaned row (Task 15c
 * fix 2).
 */
export function tableRowFor(node: Node): Element | null {
  const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
  return el?.closest(TABLE_ROW) ?? null;
}

/** A table row's text, exactly as the reader puts it in its block. */
export function tableRowText(row: Element): string {
  return rowText(row);
}

/** An element that is part of a line of text: no block inside it, not code. */
function isInline(el: Element): boolean {
  return (INLINE_TAGS.test(el.tagName) || el.matches('.katex')) && !el.querySelector(STRUCTURAL) && !el.matches(CODE_BLOCK);
}

/**
 * Reads an element's children in order. Text nodes and inline elements next to each other form a
 * paragraph; block children are read as blocks. Nothing is skipped: text beside block children is
 * kept (it used to be dropped, because only element children were visited).
 */
function visitChildren(el: Element, out: Block[]): void {
  let run = '';
  const flush = () => {
    push(out, 'paragraph', collapse(run));
    run = '';
  };
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3) {
      run += node.textContent ?? '';
    } else if (node.nodeType === 1) {
      const child = node as Element;
      if (child.matches(EXCLUDE) || isCitation(child) || isNonText(child)) continue;
      if (isInline(child)) {
        run += ` ${textOf(child)} `;
      } else {
        flush();
        visit(child, out);
      }
    }
  }
  flush();
}

function visit(el: Element, out: Block[]): void {
  if (el.matches(EXCLUDE) || isCitation(el) || isNonText(el)) return;
  const tag = el.tagName.toLowerCase();

  if (el.matches(CODE_BLOCK)) return pushCode(el, out);
  if (el.matches(WIDGET)) return pushWidget(el, out);
  if (el.matches(MATH_DISPLAY)) return push(out, 'paragraph', `$$${formulaOf(el)}$$`);
  if (tag === 'p') return push(out, 'paragraph', textOf(el, NESTED));
  if (/^h[1-6]$/.test(tag)) return push(out, 'heading', textOf(el));
  if (tag === 'blockquote') {
    push(out, 'blockquote', textOf(el, NESTED));
    return visitNested(el, out); // lists and code inside a quote are blocks of their own
  }
  if (tag === 'ul' || tag === 'ol') return visitList(el, out);
  if (tag === 'table') return visitTable(el, out);
  if (tag === 'pre') return push(out, 'code', normalizeCode(readableText(el)));

  // A wrapper (a table component, a "box" card, ...). If anything inside is a block, read it child
  // by child. If it is only text and inline elements, its text is one paragraph.
  const holdsBlocks = el.querySelector(STRUCTURAL) !== null || Array.from(el.children).some((c) => !isInline(c));
  if (holdsBlocks) visitChildren(el, out);
  else push(out, 'paragraph', textOf(el));
}

/** An assistant answer's element (`[data-markdown-text-style="assistant-message"]`, with or without the renderer inside) as ordered blocks. */
export function assistantBlocks(root: Element): Block[] {
  const out: Block[] = [];
  if (root.matches(CODE_BLOCK)) {
    pushCode(root, out);
    return out;
  }
  visitChildren(root, out);
  return out;
}

/** A user message bubble (`data-user-message-bubble`) as paragraphs, line breaks kept. */
export function userBlocks(bubble: Element): Block[] {
  const wraps = Array.from(bubble.querySelectorAll('.whitespace-pre-wrap')).filter(
    (el) => !el.parentElement?.closest('.whitespace-pre-wrap'),
  );
  const out: Block[] = [];
  for (const wrap of wraps) {
    const text = readableText(wrap).replace(/\r\n?/g, '\n').trim();
    for (const paragraph of text.split(/\n(?:[ \t]*\n)+/)) push(out, 'paragraph', paragraph.trim());
  }
  return out;
}

/** The nearest block element around a node (a selection's anchor), or null. */
export function blockElementFor(node: Node): Element | null {
  const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
  const widget = el?.closest(WIDGET);
  // Inside a widget the only block is one of its read formulas; a block around the widget is not the
  // highlight's paragraph.
  if (el && widget) return widgetFormulas(widget).find((k) => k.contains(el)) ?? null;
  return el?.closest(BLOCK_ANCESTORS) ?? null;
}

/** The text of one block element, as extraction above would give it (code keeps its newlines). */
export function blockElementText(el: Element, anchor?: Node): string {
  // `anchor` (where the selection starts) matters only for a windowed code block, to pick the run of lines around it.
  if (el.matches(CODE_BLOCK)) return isWindowedCode(el) ? windowedRunText(el, anchor) : codeOf(el);
  if (el.matches('.katex') && el.closest(WIDGET)) return `$$${formulaOf(el)}$$`; // as pushWidget reads it
  if (el.tagName.toLowerCase() === 'pre') return normalizeCode(readableText(el));
  if (el.tagName.toLowerCase() === 'li') return textOf(el, NESTED);
  return textOf(el, NESTED);
}
