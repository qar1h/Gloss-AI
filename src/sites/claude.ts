// The claude.ai SiteAdapter implementation. All claude.ai-specific selectors live in
// this file and nowhere else — verified against real markup saved in fixtures/
// (fixtures/short-chat.html, fixtures/claude-user-message.html, fixtures/claude-message.html).
//
// TWO layouts are read, because claude.ai changed its markup in 2026-12 and may roll it out
// gradually. Both have one row per message, a `[data-testid="transcript-row"]` carrying:
//   - `data-index`               stable-for-the-session position, used as the message id
//   - `data-last-message`        "true" only on the final row in the conversation
//
// Before 2026-12 (short-chat.html, long-chat-with-code.html; pinned by claude.golden.test.ts):
//   - the row itself carries `data-perf-row` ("human" | "assistant") and `data-perf-row-streaming`
//   - user text:      [data-cds="UserMessage"] [data-testid="user-message"]
//   - assistant text: [data-cds="Prose"] [data-perf-reply-text]
//     (this correctly excludes the "Thought for Xs" status pill, which is a sibling, not a parent)
//
// From 2026-12 (claude-conversation-2026-12.html; claudeNewLayout.test.ts):
//   - `data-perf-row` and `data-perf-row-streaming` moved to the row's own
//     `<article data-transcript-row>`; `data-perf-reply-text` is gone
//   - user text:      unchanged
//   - assistant text: [data-cds="AssistantMessage"] [data-cds="Prose"]; a screen-reader heading
//     ("Claude responded: …") sits inside AssistantMessage but outside Prose, so it is not read
//   - the feed element below was not in the capture; the rows' parent is watched instead
//
// Math (claude-math.html, 2026-12-12; claudeMath.test.ts): KaTeX. Each formula is a `.katex` holding
// it three times (MathML, the TeX source in `annotation[encoding="application/x-tex"]`, the glyphs in
// `.katex-html`); display math is a `span.katex-display` directly in the block container. A formula
// is read once, from its TeX source, as `$…$` (`$$…$$` for display math), and display math is a
// block of its own. Before this every formula was read three times and display math was dropped.
//
// Tables (claude-table.html, 2026-12-23; claudeTable.test.ts): a `table` inside `div.md-table-scroll`,
// its cells holding their text directly. Each row is one `list-item` block, cells joined with ' | ',
// header first, as ChatGPT and the Gemini app read a row. Before this every table was left out.
//
// Tool use (claude-tool-use.html, claude-tool-use-2.html, 2026-12-13; claudeToolUse.test.ts): an
// answer that used a tool holds tool rows (`[data-testid="TurnStatus"]`: "Searched the web", "Used a
// tool", a status line) between, and even before, its Proses. Every body (an outer Prose outside
// every exclusion) is read, in order, as one message; tool rows, source chips (`[data-citations]`,
// inside a Prose), the screen-reader heading and the action bar are named exclusions
// (claudeExclusions.ts). A highlight in one gets a reason; text in neither is a structure-only
// warning. Until v12 such an answer was refused and never indexed.
//
// The role comes first from the named component (UserMessage / AssistantMessage), which names it
// directly, and otherwise from `data-perf-row`, which is on every row whatever its content (an
// attachment-only question may have no text element). If the two disagree the row is not read.

import type { QuestionLookup, RecentLookup, SiteAdapter, SiteMessage, SiteTextMessage } from './types';
import { contiguousPrecedingRun } from './contiguity';
import { acrossCellsOfOneRow, comparePoints, formulaSelected, highlightAfterMove, highlightWithFormulas, selectedText, trimToReadable, type MixedOptions } from './formulaSelection';
import { type ClaudeExclusion, EXCLUDED_SELECTOR, PROSE, bodiesOf, exclusionAt, outermostExcludedElementAt, questionExclusionAt, withoutExcluded } from './claudeExclusions';
import { elementShape } from './structure';
import { withListMarker } from './listMarkers';
import { NON_TEXT_SELECTOR, readableText, stripNonText } from './nonText';
import { chipRects } from './selectionChips';
import type { Block, BlockType } from '@/rag/types';
import { blocksToText } from '../rag/chunker'; // relative on purpose: keeps this file loadable under vitest, which has no `@/` alias

const ROW_SELECTOR = '[data-testid="transcript-row"]';
const FEED_SELECTOR = 'div[role="feed"][data-perf-region="transcript"]';
/** 2026-12: where a row's role and streaming flag live (before, on the row itself). */
const ROW_STATE_SELECTOR = 'article[data-transcript-row][data-perf-row]';
const USER_MESSAGE = '[data-cds="UserMessage"]';
const ASSISTANT_MESSAGE = '[data-cds="AssistantMessage"]';
const USER_TEXT_SELECTOR = `${USER_MESSAGE} [data-testid="user-message"]`;
const OLD_ASSISTANT_TEXT_SELECTOR = `${PROSE} [data-perf-reply-text]`;
/**
 * claude.ai's icon component: a one-character private-use glyph from an icon font, sitting in
 * `aria-hidden` wrappers, e.g. at the end of every source chip (`<span data-cds="Icon">\uf003</span>`
 * after the " +3") and in each tool row's button. It is not text a user can see or select as text, so
 * it does not count as a character when deciding that a selection boundary touches an excluded part
 * with zero characters (`adjustSelection`). Deliberately NOT all `[aria-hidden="true"]`: KaTeX marks
 * its visible glyphs `aria-hidden` too. Read off claude-tool-use-2.html and claude-tool-use.html.
 */
const ICON = '[data-cds="Icon"]';
/**
 * Visually hidden text (Tailwind's screen-reader-only class): clipped to a pixel, so no user sees or
 * selects it as text. Every tool row ends with one, `span.sr-only[role=status]`, repeating the row's
 * title for screen readers (claude-tool-use.html, claude-tool-use-2.html). Like ICON it does not
 * count as a character in `adjustSelection`'s "zero characters selected" check, and ONLY there:
 * what is read and indexed is decided by the exclusions (claudeExclusions.ts), never by this.
 */
const HIDDEN_TEXT = '.sr-only';
const DISPLAY_MATH = '.katex-display';
const FORMULA = '.katex';
const TEX_SOURCE = 'annotation[encoding="application/x-tex"]';
const FORMULA_GLYPHS = '.katex-html';
/**
 * A table row is a block (v12 Task 15b item 1, claude-table.html): a table's cells hold their text
 * directly, in none of the other tags, so before this every table was left out of the message, the
 * nearby messages and the index. A row is read as ChatGPT's and the Gemini app's readers read one.
 */
const TABLE_ROW = 'tr';
const BLOCK_SELECTOR = `p, li, h1, h2, h3, h4, h5, h6, blockquote, pre, ${TABLE_ROW}, ${DISPLAY_MATH}`;
/**
 * The site's own chip on a selection ("Reply", "Read aloud"; fixture claude-chip.html, P2 2026-12-13):
 * a fixed `div[data-selection-tooltip]`, the last child of <body>, holding the toolbar. Only ever moves
 * our Explain button (getSelectionChipRects).
 */
const SELECTION_CHIP = '[data-selection-tooltip] [role="toolbar"]';

type Role = 'user' | 'assistant';

/** The element carrying `data-perf-row`: the row (old layout) or its one article (2026-12). */
function rowState(row: HTMLElement): HTMLElement | null {
  if (row.dataset.perfRow !== undefined) return row;
  const carriers = row.querySelectorAll<HTMLElement>(ROW_STATE_SELECTOR);
  return carriers.length === 1 ? carriers[0]! : null;
}

function perfRole(row: HTMLElement): Role | null {
  const perfRow = rowState(row)?.dataset.perfRow;
  if (perfRow === 'human') return 'user';
  if (perfRow === 'assistant') return 'assistant';
  return null;
}

/** 'conflict' when a row holds both components (never seen). */
function namedRole(row: HTMLElement): Role | 'conflict' | null {
  const user = row.querySelector(USER_MESSAGE) !== null;
  const assistant = row.querySelector(ASSISTANT_MESSAGE) !== null;
  if (user && assistant) return 'conflict';
  return user ? 'user' : assistant ? 'assistant' : null;
}

/**
 * Why a row can't be read, or null when it can. (Until v12 an answer with more than one Prose was
 * refused here; those are tool-use answers, now read body by body: claudeExclusions.ts.)
 */
function unreadableBecause(row: HTMLElement): 'role' | 'id' | null {
  if (row.dataset.index === undefined) return 'id';
  const named = namedRole(row);
  const perf = perfRole(row);
  if (named === 'conflict' || (named && perf && named !== perf) || (!named && !perf)) return 'role';
  return null;
}

function roleFromRow(row: HTMLElement): Role | null {
  if (unreadableBecause(row) !== null) return null;
  const named = namedRole(row);
  return named === 'user' || named === 'assistant' ? named : perfRole(row);
}

/**
 * The elements holding a message's text, in whichever layout the row uses, in document order: the
 * question's text, an old-layout answer's reply text, or a 2026-12 answer's bodies (one, or one per
 * stretch of text between tool rows).
 */
function contentElements(row: HTMLElement, role: Role): HTMLElement[] {
  const one = (el: HTMLElement | null): HTMLElement[] => (el ? [el] : []);
  if (role === 'user') return one(row.querySelector<HTMLElement>(USER_TEXT_SELECTOR));
  const answer = row.querySelector(ASSISTANT_MESSAGE);
  if (answer) return bodiesOf(answer) as HTMLElement[];
  return one(row.querySelector<HTMLElement>(OLD_ASSISTANT_TEXT_SELECTOR));
}

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** The change key's text: every body flattened, excluded parts (source chips) left out, as the blocks leave them out. */
function textOf(row: HTMLElement, role: Role): string {
  return normalizeWhitespace(contentElements(row, role).map((el) => readableText(withoutExcluded(el))).join(' '));
}

const unreadWarned = new Set<string>();

/**
 * Text in an answer that is in no body and no named exclusion is not read, and logged once per
 * shape (tag and attribute names from the text up to the answer, never text). It only drives this
 * warning: the bodies are read whatever else the answer holds (decision 11).
 */
function warnUnreadText(row: HTMLElement): void {
  const answer = row.querySelector(ASSISTANT_MESSAGE);
  if (!answer) return;
  const bodies = bodiesOf(answer);
  const walker = answer.ownerDocument.createTreeWalker(answer, 4 /* NodeFilter.SHOW_TEXT */);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const parent = n.parentElement;
    if (!parent || !(n.textContent ?? '').trim() || parent.closest(NON_TEXT_SELECTOR)) continue;
    if (bodies.some((b) => b.contains(n)) || exclusionAt(n, answer)) continue;
    const path = pathFrom(parent, answer as HTMLElement).join(' < ');
    if (unreadWarned.has(path)) continue;
    unreadWarned.add(path);
    console.warn('[gloss-ai] claude.ai: an answer holds text outside its bodies and every named exclusion; it is not read. Structure only:', {
      row: row.dataset.index ?? '(no data-index)',
      path,
    });
  }
}

/**
 * A message's whole text for the prompt, built from the SAME blocks the chunker indexes and
 * rendered by the same function (blocksToText), so a whole message and its excerpts can't
 * drift apart. Unlike textOf (everything flattened to one line, which also glues the code
 * block's language label onto its first line), code keeps its newlines and indentation.
 * Falls back to the flat text only when the message has no recognised blocks at all.
 */
function contentOf(row: HTMLElement, role: Role): string {
  const blocks = blocksOf(row, role);
  if (blocks.length > 0) return blocksToText(blocks);
  return textOf(row, role);
}

/** Every body's blocks, in order, as one message. */
function blocksOf(row: HTMLElement, role: Role): Block[] {
  if (role === 'assistant') warnUnreadText(row);
  return contentElements(row, role).flatMap((el) => getBlocks(el));
}

/** Attribute names and component names in a row: its structure, never its text. */
function rowStructure(row: HTMLElement): { attributes: string[]; components: string[]; proses: number } {
  const attributes = new Set<string>();
  const components = new Set<string>();
  for (const el of [row, ...Array.from(row.querySelectorAll('*'))]) {
    for (const a of Array.from(el.attributes)) if (a.name.startsWith('data-') || a.name === 'role') attributes.add(a.name);
    const cds = el.getAttribute('data-cds');
    if (cds) components.add(cds);
  }
  return { attributes: Array.from(attributes).sort(), components: Array.from(components).sort(), proses: row.querySelectorAll(PROSE).length };
}

/** Tag and attribute names from the selection up to the row, never text. */
function pathFrom(start: Element | null, row: HTMLElement): string[] {
  const path: string[] = [];
  for (let el = start; el && el !== row.parentElement; el = el.parentElement) {
    const names = Array.from(el.attributes).map((a) => a.name).filter((n) => n.startsWith('data-') || n === 'role');
    path.push(names.length > 0 ? `${el.tagName.toLowerCase()}[${names.join(',')}]` : el.tagName.toLowerCase());
  }
  return path;
}

const layoutWarnedFor = new Set<string>();

/** Once per chat: rows exist but not one is recognised, which means the site changed, not the chat. */
function warnLayoutChanged(rows: HTMLElement[]): void {
  const chat = claudeAdapter.getConversationId() ?? '(no chat id)';
  if (layoutWarnedFor.has(chat)) return;
  layoutWarnedFor.add(chat);
  console.warn(
    `[gloss-ai] claude.ai: none of the ${rows.length} message rows on this page is recognised. The site's layout may have changed; Explain and indexing will not work here until the claude.ai adapter is updated. First row's structure:`,
    rowStructure(rows[0]!),
  );
}

function closestRow(node: Node): HTMLElement | null {
  const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  return el?.closest<HTMLElement>(ROW_SELECTOR) ?? null;
}

function allRows(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(ROW_SELECTOR));
}

/** The formula (`.katex`) a node is in, or null. */
function formulaRootAt(node: Node): Element | null {
  const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  return el?.closest(FORMULA) ?? null;
}

/**
 * A formula as it is written in the message text: its TeX source, `$$…$$` for display math and
 * `$…$` inline. Without a TeX source (not seen) its rendered glyphs, once, never the MathML too.
 */
function formulaSource(formula: Element): string {
  const tex = formula.querySelector(TEX_SOURCE)?.textContent ?? '';
  if (!tex.trim()) return normalizeWhitespace((formula.querySelector(FORMULA_GLYPHS) ?? formula).textContent ?? '');
  const source = normalizeWhitespace(tex);
  return formula.closest(DISPLAY_MATH) ? `$$${source}$$` : `$${source}$`;
}

/** In a detached copy: every formula replaced by its source text, so it is read once. */
function writeFormulas(clone: Element): void {
  const doc = clone.ownerDocument;
  for (const display of Array.from(clone.querySelectorAll(DISPLAY_MATH))) {
    const formula = display.querySelector(FORMULA);
    display.replaceWith(doc.createTextNode(formula ? ` ${formulaSource(formula)} ` : ' '));
  }
  for (const formula of Array.from(clone.querySelectorAll(FORMULA))) formula.replaceWith(doc.createTextNode(formulaSource(formula)));
}

function blockType(el: Element): BlockType {
  if (el.matches(DISPLAY_MATH)) return 'paragraph';
  switch (el.tagName) {
    case 'PRE': return 'code';
    case 'BLOCKQUOTE': return 'blockquote';
    case 'LI': return 'list-item';
    case 'TR': return 'list-item'; // a table row, the block type ChatGPT's and the Gemini app's readers use for one
    case 'P': return 'paragraph';
    default: return 'heading'; // H1-H6
  }
}

function blockText(el: Element, type: BlockType): string {
  if (type === 'code') {
    return readableText(withoutExcluded(el)).replace(/^\n+/, '').replace(/\s+$/, '');
  }
  if (el.matches(DISPLAY_MATH)) {
    const formula = el.querySelector(FORMULA);
    return formula ? formulaSource(formula) : '';
  }
  if (el.matches(TABLE_ROW)) return rowText(el);
  return inlineText(el);
}

/** A block's own text on one line: source chips, code blocks and tables (blocks of their own) left out, formulas as TeX. */
function inlineText(el: Element): string {
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll(EXCLUDED_SELECTOR).forEach((x) => x.remove()); // source chips (claudeExclusions.ts)
  clone.querySelectorAll('pre, table').forEach((block) => block.remove());
  writeFormulas(clone);
  stripNonText(clone);
  separateWords(clone);
  return normalizeWhitespace(clone.textContent ?? '');
}

/** In a detached copy: a <br> is a space, and a block inside (a cell's <p>, a <li>, ...) is followed by one, so words never glue. */
function separateWords(clone: Element): void {
  const doc = clone.ownerDocument;
  for (const br of Array.from(clone.querySelectorAll('br'))) br.replaceWith(doc.createTextNode(' '));
  for (const block of Array.from(clone.querySelectorAll('p, div, li, ul, ol, blockquote, h1, h2, h3, h4, h5, h6'))) {
    block.after(doc.createTextNode(' '));
  }
}

/**
 * A table row: its cells' text joined with ' | ', header cells too, as ChatGPT's and the Gemini app's
 * readers write a row; an empty cell keeps its slot ("A |  | C"). Empty when every cell is.
 */
function rowText(row: Element): string {
  const cells = Array.from(row.children).filter((c) => /^(td|th)$/i.test(c.tagName));
  const values = cells.map((c) => inlineText(c));
  return values.some(Boolean) ? values.join(' | ').trim() : '';
}

/**
 * Extracts ordered, typed blocks from a message's content root, de-duplicating
 * nested matches: a block is dropped if a closer ancestor also matches
 * BLOCK_SELECTOR (e.g. blockquote > p — the blockquote already owns that text),
 * except `pre`, which always wins regardless of nesting (e.g. li > pre keeps the
 * pre as its own code block; blockText() above strips any nested `pre` out of a
 * surrounding block's own text so the code isn't also duplicated there).
 */
function getBlocks(messageRoot: HTMLElement): Block[] {
  const candidates = Array.from(messageRoot.querySelectorAll<HTMLElement>(BLOCK_SELECTOR));
  const kept = candidates.filter((el) => {
    if (el.closest(NON_TEXT_SELECTOR)) return false; // e.g. a <p> inside a <template> or <noscript>
    const excluded = el.closest(EXCLUDED_SELECTOR);
    if (excluded && messageRoot.contains(excluded)) return false; // e.g. an opened tool row inside a body (not seen)
    if (el.tagName === 'PRE') return true;
    if (el.closest('pre')) return false;
    // A row always wins, as a <pre> does: a table inside a list item or a quote is read row by row, and
    // inlineText leaves it out of the item's own text. A block inside a cell is part of its row.
    if (el.matches(TABLE_ROW)) return true;
    if (el.parentElement?.closest(TABLE_ROW)) return false;
    const ancestorBlock = el.parentElement?.closest(BLOCK_SELECTOR);
    return !(ancestorBlock && messageRoot.contains(ancestorBlock));
  });
  return kept.flatMap((el): Block[] => {
    const type = blockType(el);
    const text = blockText(el, type);
    if (el.tagName === 'TR') return text ? [{ type, text }] : []; // an all-empty row is no block, as on the other sites
    // A nested <li> is never kept (its outer item owns its text), so only top-level items get a marker.
    return [{ type, text: type === 'list-item' ? withListMarker(el, text) : text }];
  });
}

/** Every row before `row` in the DOM, nearest-first, whether or not it is the previous *message*. */
function domPrecedingRows(row: HTMLElement): HTMLElement[] {
  const rows: HTMLElement[] = [];
  let sibling = row.previousElementSibling;
  while (sibling) {
    if (sibling.matches(ROW_SELECTOR)) rows.push(sibling as HTMLElement);
    sibling = sibling.previousElementSibling;
  }
  return rows;
}

/**
 * The rows that really are the messages just before `row` in the chat, nearest-first. claude.ai
 * virtualizes long chats, so the mounted rows can be disconnected islands, and the previous row
 * in the DOM is not necessarily the previous message (seen live: 217's DOM neighbour was 126).
 * The walk stops at the first break in `data-index`, counting EVERY row, including ones this
 * adapter doesn't recognise as messages. `endsAtGap` is false only when the run reached message 0.
 */
function precedingRun(row: HTMLElement): { rows: HTMLElement[]; endsAtGap: boolean } {
  const all = [row, ...domPrecedingRows(row)];
  const run = contiguousPrecedingRun(all.map((r) => Number(r.dataset.index)));
  return { rows: all.slice(1, 1 + run.length), endsAtGap: run.endsAtGap };
}

function elementOf(node: Node): Element | null {
  return node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
}

/** The excluded part of an answer (claudeExclusions.ts) that `node` is in, or null. */
function excludedPartAt(node: Node, row: HTMLElement): ClaudeExclusion | null {
  const answer = row.querySelector(ASSISTANT_MESSAGE);
  return answer ? exclusionAt(node, answer) : null;
}

/**
 * The one refusal getMessageForNode makes for a part of an answer: `node` is inside an excluded part (a tool
 * row, a source chip, the action bar). Shared with adjustSelection, which moves an end out of exactly these
 * parts (Task 15c fix 1), so the two cannot drift apart.
 */
function inExcludedPart(node: Node): boolean {
  const row = closestRow(node);
  return row !== null && excludedPartAt(node, row) !== null;
}

/**
 * A text-less point in a row beside its message's text: in the row, but in none of the elements the
 * message is read from, and holding no text of its own (the empty `<i>` and spans at the top of a 2026-12
 * row, a point between the row's parts). The v12 spacer fix (seen live on ChatGPT, 2026-12-24).
 *
 * NOT a refusal, unlike inExcludedPart: on claude.ai the row is the message, so getMessageForNode already
 * finds the right one from here (and a selection wholly here has no reason to give). adjustSelection moves
 * an end off such a point only so the click reads exactly what the words alone give: without the move, a
 * drag from the top of a row into its first block got a <paragraph> of just the selected words instead of
 * that block.
 */
function textlessBesideText(node: Node): boolean {
  if (node.nodeType === 3 && (node as Text).data.trim()) return false;
  const row = closestRow(node);
  const role = row ? roleFromRow(row) : null;
  return row !== null && role !== null && !contentElements(row, role).some((el) => el.contains(node));
}

/**
 * The part of a QUESTION row that `node` is in which is not the question (claudeExclusions.ts: the hidden
 * "You said: …" heading, the time and buttons), or null. Cleaning only (Task 15c fix round 2): a drag across
 * a question row leaves them out. The reader never read them (it reads the question's text element only).
 */
function questionPartAt(node: Node, row: HTMLElement): ClaudeExclusion | null {
  return roleFromRow(row) === 'user' ? questionExclusionAt(node, row) : null;
}

/** The body of an answer that `node` is in, or null (a question, an old-layout answer, a tool row, …). */
function bodyAt(node: Node): Element | null {
  const answer = closestRow(node)?.querySelector(ASSISTANT_MESSAGE);
  return answer ? (bodiesOf(answer).find((body) => body.contains(node)) ?? null) : null;
}

/** The outermost excluded element of the answer that holds `node`, or null (not in an answer, or in no exclusion). */
function excludedElementAt(node: Node): Element | null {
  const answer = closestRow(node)?.querySelector(ASSISTANT_MESSAGE);
  return answer ? outermostExcludedElementAt(node, answer) : null;
}

/**
 * True when no character a user can see lies between the two boundaries: only empty text nodes,
 * text in style/script and the like, and icon-font glyphs (ICON) and visually hidden text (HIDDEN_TEXT) do not count. Strict otherwise:
 * whitespace is a character.
 */
function holdsNoText(startNode: Node, startOffset: number, endNode: Node, endOffset: number, within: Node): boolean {
  const pieces = selectedText({ startContainer: startNode, startOffset, endContainer: endNode, endOffset, commonAncestorContainer: within });
  return pieces.every((p) => p.text === '' || p.node.parentElement?.closest(NON_TEXT_SELECTOR) || p.node.parentElement?.closest(ICON) || p.node.parentElement?.closest(HIDDEN_TEXT));
}

/**
 * A selection boundary at the very edge of an excluded part (a source chip, a tool row), with zero
 * of its characters selected, is moved just outside it; otherwise the selection is left as it is
 * (SiteAdapter.adjustSelection). `range` is never touched: the result is `range` itself or a clone.
 */
function adjustSelectionAroundExclusions(range: Range): Range {
  const startPart = excludedElementAt(range.startContainer);
  const endPart = excludedElementAt(range.endContainer);
  // Start: no character of the part between the start and the part's end. End: none between the part's start and the end.
  const moveStart =
    startPart !== null && holdsNoText(range.startContainer, range.startOffset, startPart, startPart.childNodes.length, startPart);
  const moveEnd = endPart !== null && holdsNoText(endPart, 0, range.endContainer, range.endOffset, endPart);
  if (!moveStart && !moveEnd) return range;

  const indexOf = (node: Node) => Array.from(node.parentNode!.childNodes).indexOf(node as ChildNode);
  const start = moveStart ? { node: startPart!.parentNode!, offset: indexOf(startPart!) + 1 } : { node: range.startContainer, offset: range.startOffset };
  const end = moveEnd ? { node: endPart!.parentNode!, offset: indexOf(endPart!) } : { node: range.endContainer, offset: range.endOffset };
  // Empty or inverted after the move: keep the selection as it was.
  if (comparePoints(start.node, start.offset, end.node, end.offset) >= 0) return range;

  const adjusted = range.cloneRange();
  if (moveStart) adjusted.setStartAfter(startPart!);
  if (moveEnd) adjusted.setEndBefore(endPart!);
  return adjusted;
}

/** What a highlight inside an excluded part gets in the popup instead of an explanation. */
const EXCLUDED_REASONS: Record<string, string> = {
  'tool row': "This is one of Claude's tool steps, not part of its answer, so I don't explain it.",
  'source chip': "This is a source link, not part of Claude's answer, so I don't explain it.",
};
const EXCLUDED_REASON_DEFAULT =
  "This is part of the page around Claude's answer (a label, a button or the time), not the answer itself, so there is nothing to explain.";

/**
 * Code-block chrome (the language label, the Copy button): text outside every block whose nearest
 * container holding a <pre> holds no other block. The reader never reads it (it reads blocks only), and
 * this is the rule claudeMath.test.ts's "no words lost" check names as the only text outside blocks.
 */
function inCodeChrome(node: Text): boolean {
  const el = node.parentElement;
  if (!el || el.closest(BLOCK_SELECTOR)) return false;
  for (let container: Element | null = el; container; container = container.parentElement) {
    if (container.querySelector('pre')) return Array.from(container.querySelectorAll(BLOCK_SELECTOR)).every((b) => b.closest('pre'));
  }
  return false;
}

/**
 * What the shared selection cleaning (highlightWithFormulas, the same as ChatGPT's) needs from this site:
 * KaTeX's drawn part, the text the reader leaves out (an excluded part: a source chip, a tool row, the
 * action bar; a question row's hidden heading, time and buttons; and code chrome), and code (a <pre>), whose
 * whitespace is kept.
 */
const MIXED: MixedOptions = {
  glyphs: FORMULA_GLYPHS,
  leaveOut: (node: Text) => {
    const row = closestRow(node);
    return (row !== null && (excludedPartAt(node, row) !== null || questionPartAt(node, row) !== null)) || inCodeChrome(node);
  },
  verbatim: 'pre',
};

/**
 * The selection's text without the text of any excluded part it touches (a source chip, a tool
 * row, the action bar) or code chrome, and with each whole formula written once as its TeX, or null when
 * it touches none of those, no hidden copy of a formula and no whole formula (the browser's own selection
 * text is then right). Null too when nothing but excluded text was selected. With `force` (a paragraph
 * across blocks), the cleaned text even when nothing was cleaned.
 *
 * Written as the reader writes it, and as ChatGPT's cleaning writes it (formulaSelection.ts): one line per
 * block, a table row one line with its cells joined by ' | ', code (a <pre>) verbatim; text inside
 * style/script/template skipped; a KaTeX formula, which holds its text three times (MathML, TeX
 * annotation, glyphs; failure-mode item 8), written once. A formula whose glyphs are all selected is its
 * TeX source (`formulaSource`: `$…$`, `$$…$$`). A partly covered one keeps only the glyphs that were
 * selected, never its MathML or TeX: the TeX of a part of a formula can't be cut out of the whole.
 */
function selectionWithoutExcluded(range: Range, force = false): string | null {
  return highlightWithFormulas(range, formulaRootAt, formulaSource, { ...MIXED, force });
}

/** The one block a selection lies in, or null when it lies in none (across blocks, or outside a row). */
function selectionBlock(range: Range): Element | null {
  const common = range.commonAncestorContainer;
  if (!common || !closestRow(common)) return null;
  const el = elementOf(common);
  const block = el?.closest(BLOCK_SELECTOR) ?? null;
  if (!el || !block || block.matches('pre')) return block;
  // As getBlocks indexes a table (Task 15b fix 2): a block inside a row is part of the row, and a
  // selection inside a table but across rows is across blocks, even when the table sits in a list item
  // or a quote (whose own text leaves the table out). Neither layout is in a capture.
  const row = el.closest(TABLE_ROW);
  if (row) return row;
  const table = el.closest('table');
  return table && block.contains(table) ? null : block;
}

/** A selection inside an answer that lies in no one block: it crosses blocks (getParagraphAround's multi-block case). */
function acrossAnswerBlocks(range: Range): boolean {
  if (!range.commonAncestorContainer) return false;
  const row = closestRow(range.commonAncestorContainer);
  return row !== null && roleFromRow(row) === 'assistant' && selectionBlock(range) === null;
}

/**
 * A selection across cells of one table row of an answer: written as the cleaned row (Task 15c fix 2), as
 * on ChatGPT and the Gemini app, never the browser's text, whose cells are separated by tabs. Its
 * <paragraph> is still the row (selectionBlock).
 */
function acrossAnswerCells(range: Range): boolean {
  if (!range.commonAncestorContainer) return false;
  const row = closestRow(range.commonAncestorContainer);
  return row !== null && roleFromRow(row) === 'assistant' && acrossCellsOfOneRow(range);
}

/**
 * The highlight for a selection read as it is. A whole formula as its TeX; else the selection's own text
 * (null), unless it touches an excluded part (a source chip, a tool row), whose text is then dropped from the
 * highlight. Across blocks of an answer, always the reader's lines, as on ChatGPT and the Gemini app (Task
 * 15b fix 1): the browser's own text puts an empty line after a block with a margin. Across cells of one
 * table row, always the cleaned row (Task 15c fix 2).
 */
function highlightOf(range: Range): string | null {
  const formula = formulaSelected(range, formulaRootAt);
  if (formula) return formulaSource(formula);
  return selectionWithoutExcluded(range) ?? (acrossAnswerBlocks(range) || acrossAnswerCells(range) ? selectionWithoutExcluded(range, true) : null);
}

/** A selection with an end on a text-less point beside its message's text (adjustSelection moves it). */
function endsTextlessBeside(range: Range): boolean {
  return !!range.startContainer && !!range.endContainer && (textlessBesideText(range.startContainer) || textlessBesideText(range.endContainer));
}

/**
 * The words of a moved selection as the browser shows them, for when they need no cleaning but the move
 * skipped text (the hidden "You said: …" heading; highlightAfterMove). In a question, the range's own text:
 * the question is one pre-wrap <p>, so it holds the typed line breaks exactly (fix round 1: the cleaned text
 * made them spaces). In an answer, the cleaned text (one block, nothing dropped): a range's own text has no
 * line break at a <br>, where the browser's selection text has one.
 */
function wordsAsTheBrowserShowsThem(words: Range): string | null {
  if (elementOf(words.commonAncestorContainer)?.closest(USER_TEXT_SELECTOR)) return words.toString().trim() || null;
  return selectionWithoutExcluded(words, true);
}

export const claudeAdapter: SiteAdapter = {
  getMessageForNode(node: Node): SiteMessage | null {
    const row = closestRow(node);
    if (!row) return null;
    // Inside an excluded part (a tool row, a source chip, the action bar): not the answer, so not
    // explainable. explainBlockedReason says why.
    if (inExcludedPart(node)) return null;
    const role = roleFromRow(row);
    const id = row.dataset.index;
    if (!role || id === undefined) return null;
    return { id, role, element: row };
  },

  getMessageText(el: HTMLElement): string {
    const role = roleFromRow(el);
    if (!role) return '';
    return textOf(el, role);
  },

  getMessageContent(el: HTMLElement): string {
    const role = roleFromRow(el);
    if (!role) return '';
    return contentOf(el, role);
  },

  getParagraphAround(range: Range): string {
    let block = selectionBlock(range);
    // A selection across two bodies of a tool-use answer (or from a body into a tool row): the
    // paragraph is the block where it starts, so no tool-row text gets into it.
    if (!block && range.startContainer && range.endContainer) {
      const startBody = bodyAt(range.startContainer);
      if (startBody && startBody !== bodyAt(range.endContainer)) {
        const startBlock = elementOf(range.startContainer)?.closest(BLOCK_SELECTOR);
        if (startBlock && startBody.contains(startBlock)) block = startBlock;
      }
    }
    // Same per-block text the chunker uses: a code block keeps its newlines (a flattened
    // one-line "paragraph" would not even match the selection's own line breaks). Display math
    // inside a paragraph or list item is part of that block, as getBlocks indexes it.
    const indexed = block?.matches(DISPLAY_MATH) ? (block.parentElement?.closest(BLOCK_SELECTOR) ?? block) : block;
    if (indexed) return blockText(indexed, blockType(indexed));
    // A selection across blocks of an answer: the same cleaned, line-keeping text as ChatGPT's (Task 15 P):
    // one line per block, code verbatim, chips and code chrome left out, whole formulas as TeX.
    if (acrossAnswerBlocks(range)) {
      const cleaned = selectionWithoutExcluded(range, true);
      if (cleaned) return cleaned;
    }
    return normalizeWhitespace(selectionWithoutExcluded(range) ?? range.toString());
  },

  getUserQuestionFor(assistantMessageId: string): QuestionLookup {
    const row = allRows().find((r) => r.dataset.index === assistantMessageId);
    if (!row) return { message: null, status: 'not-loaded' };
    const { rows, endsAtGap } = precedingRun(row);
    for (const candidate of rows) {
      const role = roleFromRow(candidate);
      const id = candidate.dataset.index;
      if (role === 'user' && id !== undefined) {
        return { message: { id, role, text: contentOf(candidate, 'user') }, status: 'found' };
      }
    }
    return { message: null, status: endsAtGap ? 'not-loaded' : 'none' };
  },

  getRecentMessages(beforeId: string, count: number): RecentLookup {
    const row = allRows().find((r) => r.dataset.index === beforeId);
    if (!row) return { messages: [], endsAtGap: true };
    const { rows, endsAtGap } = precedingRun(row);

    const nearestFirst: SiteTextMessage[] = [];
    for (const r of rows) {
      if (nearestFirst.length >= count) break;
      const role = roleFromRow(r);
      const id = r.dataset.index;
      if (role && id !== undefined) nearestFirst.push({ id, role, text: contentOf(r, role) });
    }
    return {
      messages: nearestFirst.reverse(), // back to chat order
      endsAtGap: nearestFirst.length < count && endsAtGap,
    };
  },

  watchForStreamingUpdate(el: HTMLElement, onUpdate: () => void): () => void {
    const observer = new MutationObserver(() => onUpdate());
    observer.observe(el, {
      attributes: true,
      attributeFilter: ['data-perf-row-streaming', 'data-is-streaming'],
      childList: true,
      subtree: true,
      characterData: true,
    });
    return () => observer.disconnect();
  },

  getConversationId(): string | null {
    const match = location.pathname.match(/\/chat\/([^/]+)/);
    return match?.[1] ?? null;
  },

  getTranscriptRoot(): HTMLElement | null {
    // The feed (old layout) if it is there, else the rows' parent (the 2026-12 capture has no
    // feed element). With no row yet this is null, and the indexer's poll tries again.
    return document.querySelector<HTMLElement>(FEED_SELECTOR) ?? document.querySelector(ROW_SELECTOR)?.parentElement ?? null;
  },

  observedAttributes: ['data-perf-row-streaming', 'data-last-message'],

  getAllMessages(): SiteMessage[] {
    const rows = allRows();
    const messages = rows
      .map((row) => {
        const role = roleFromRow(row);
        const id = row.dataset.index;
        return role && id !== undefined ? { id, role, element: row } : null;
      })
      .filter((m): m is SiteMessage => m !== null);
    if (rows.length > 0 && messages.length === 0) warnLayoutChanged(rows);
    return messages;
  },

  isStreaming(el: HTMLElement): boolean {
    return rowState(el)?.dataset.perfRowStreaming === 'true';
  },

  getLastMessagePosition(): number | null {
    const row = document.querySelector<HTMLElement>(`${ROW_SELECTOR}[data-last-message="true"]`);
    if (!row || row.dataset.index === undefined) return null;
    const n = Number(row.dataset.index);
    return Number.isNaN(n) ? null : n;
  },

  getChatLength(): number | null {
    // data-index counts every message from 0, so the last one's index + 1 is the chat's length.
    const last = claudeAdapter.getLastMessagePosition();
    return last === null ? null : last + 1;
  },

  getMessageBlocks(el: HTMLElement): Block[] {
    const role = roleFromRow(el);
    if (!role) return [];
    return blocksOf(el, role);
  },

  explainBlockedReason(node: Node): string | null {
    if (!claudeAdapter.getConversationId()) return 'Open a saved chat to use Explain: this page has no chat yet.';
    const row = closestRow(node);
    if (!row) return 'This text is not part of a chat message, so there is nothing to explain.';
    const excluded = excludedPartAt(node, row);
    if (excluded) return EXCLUDED_REASONS[excluded.name] ?? EXCLUDED_REASON_DEFAULT;
    const because = unreadableBecause(row);
    if (because === null) return null; // readable: nothing to explain away

    const why = "I can't read this part of the chat: claude.ai's message layout may have changed (an unfamiliar message layout).";
    // Structure only, never text: enough to capture the layout as a fixture and teach the adapter.
    const start = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
    console.info('[gloss-ai] cannot explain the selected part of the chat:', {
      why,
      row: row.dataset.index ?? '(no data-index)',
      ...rowStructure(row),
      selectedPath: pathFrom(start, row),
    });
    return why;
  },

  adjustSelection(range: Range): Range {
    // A zero-width overlap with a part moves just outside it; an end still inside a part (characters of
    // a chip or a tool row selected) moves onto the answer text the selection also holds, so only a
    // selection wholly inside a part gets its reason (Task 15c fix 1).
    // A text-less point beside the message's text (the spacer fix) moves onto the words the same way.
    return trimToReadable(
      adjustSelectionAroundExclusions(range),
      (node) => inExcludedPart(node) /* the very refusal getMessageForNode makes */ || textlessBesideText(node),
      (node) => closestRow(node) !== null && !MIXED.leaveOut!(node) && !node.parentElement?.closest(ICON) && !node.parentElement?.closest(HIDDEN_TEXT),
    );
  },

  getFormulaHighlight(range: Range): string | null {
    // An end on a text-less point beside the message's text (the spacer fix): the words the selection
    // reaches, exactly as if it had started (ended) on them (highlightAfterMove).
    const words = endsTextlessBeside(range) ? claudeAdapter.adjustSelection!(range) : range;
    return highlightAfterMove(range, words, highlightOf, wordsAsTheBrowserShowsThem);
  },

  getSelectionText(range: Range): string | null {
    return claudeAdapter.getFormulaHighlight!(range);
  },

  getSelectionChipRects(): DOMRect[] {
    return chipRects(SELECTION_CHIP);
  },

  getUnrecognizedRowIds(): string[] {
    return allRows()
      .filter((row) => roleFromRow(row) === null)
      .map((row) => `${row.dataset.index ?? '(no data-index)'}: ${elementShape(row)}`);
  },
};
