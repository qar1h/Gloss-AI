// Gemini app (gemini.google.com) message DOM -> typed blocks (v11 T2). All Gemini app selectors for
// message CONTENT live here and in geminiApp.ts; every one was read off the captured fixtures
// (fixtures/gemini-app-*.html). "Gemini app" is the chat site; our LLM is the Gemini API (src/llm/).
//
// What the fixtures showed, and what this file does about it:
//  - A message is identified by its widest element (`user-query`, `model-response`), which holds a lot
//    that is not the message: screen-reader labels, source chips INSIDE paragraphs, suggested
//    follow-ups, code labels, cards, images, footers, disclaimers. So nothing here takes a block's
//    `textContent`: the reader WALKS, skipping a named list of exclusions (EXCLUSIONS, each with why
//    and where it was seen), and writes formulas once from their `data-math` source.
//  - Prose blocks are children of `div.markdown-main-panel`. Every other component (code, a table,
//    follow-ups, a card, an image, even an inline source footnote) is wrapped in `response-element`,
//    and what is inside decides what it is.
//  - Code is `code-block > … > pre`, plain text with real-space indentation (no editor, no windowing).
//    The label ("Python") and buttons sit beside the `pre` in `.code-block-decoration`.
//  - KaTeX holds each formula three times; `[data-math]` holds its source once.
//  - A user question is `p.query-text-line` per line (an empty one for a blank line), beside a hidden
//    `h5` that repeats the whole question.
//
// Accounting. Every read can record, per text node, what happened to it: read, read as a formula, or
// left out by which exclusion. `accountAnswer` / `accountUser` turn that into a per-text-node report
// that tests check over every fixture: text that is neither read nor excluded is "unread", and text
// read from inside a custom element (a site component) that is not in KNOWN_COMPONENTS is
// "unfamiliar". Unfamiliar text is still read (an unfamiliar layout must not lose content live), but
// it fails the tests, so new site chrome shows up as a failure instead of as index pollution.
//
// Nothing here changes the page.

import type { Block } from '../rag/types';
import { withListMarker } from './listMarkers';
import { NON_TEXT_SELECTOR, isNonText, readableText } from './nonText';
import { firstClass } from './structure';

/** Why a highlight inside an excluded part gets a popup reason instead of an explanation (geminiApp.ts words it). */
export type ExclusionReason = 'thinking' | 'card' | 'image' | 'ran-code';

export interface Exclusion {
  /** Stable label, used in the accounting report and in tests. */
  name: string;
  /** Whether `el` is this excluded part. By tag name for custom elements, by class otherwise, as found. */
  matches(el: Element): boolean;
  why: string;
  /** Fixtures where it was seen (each is checked to really contain it). */
  seenIn: string[];
  /** True if it holds text in at least one of those fixtures (checked). */
  holdsText: boolean;
  /** Set when a highlight inside it gets a reason in the popup. */
  reason?: ExclusionReason;
  /**
   * Constant text read IN PLACE of the excluded part, so the message still says something was there
   * (and later turns that refer to it make sense). Constant, so nothing inside it (view state,
   * transient hints) can change the message's text or hash.
   */
  placeholder?: string;
}

/** What a generated image reads as. "Gemini app" (not a bare "Gemini"): the site made it, not our LLM. */
export const GENERATED_IMAGE_PLACEHOLDER = '[the Gemini app generated an image here]';

const sel =
  (selector: string) =>
  (el: Element): boolean =>
    el.matches(selector);

const f = (...names: string[]) => names.map((n) => `gemini-app-${n}.html`);

export const EXCLUSIONS: readonly Exclusion[] = [
  // Hold text in the fixtures.
  {
    name: 'screen-reader label',
    matches: sel('.cdk-visually-hidden'),
    why: 'screen-reader-only labels: the h5 before a question repeats the whole question ("You said …"), the h6 before an answer names the model',
    seenIn: f('code', 'formula', 'table', 'three-turns'),
    holdsText: true,
  },
  {
    name: 'source chip',
    matches: sel('sources-carousel-inline, source-inline-chip'),
    why: 'the title of a cited source, placed inside a paragraph; read, it would be glued into the sentence',
    seenIn: f('attachment', 'sources', 'three-turns'),
    holdsText: true,
  },
  {
    name: 'suggested follow-ups',
    matches: sel('follow-up'),
    why: "the site's suggested next questions, which would read as answer content",
    seenIn: f('code', 'formula', 'table'),
    holdsText: true,
  },
  {
    name: 'code label',
    matches: sel('.code-block-decoration'),
    why: 'the language label ("Python", "Code output") and the download/copy buttons above a code block',
    seenIn: f('code', 'math', 'two-code-blocks'),
    holdsText: true,
  },
  {
    name: 'response header',
    matches: sel('.response-container-header'),
    why: 'controls above an answer, such as the "Show code" toggle when the model ran code',
    seenIn: f('math', 'code'),
    holdsText: true,
  },
  {
    name: 'response footer',
    matches: sel('.response-footer'),
    why: 'status below an answer: the sources list, disclaimers and the "You stopped this response" line',
    seenIn: f('stopped', 'code'),
    holdsText: true,
  },
  {
    name: 'response disclaimers',
    matches: sel('model-response-disclaimers'),
    why: 'the "…can make mistakes" line the site puts beside the last answer of a chat',
    seenIn: f('three-turns', 'two-code-blocks', 'code'),
    holdsText: true,
  },
  // Decided out of scope (decisions 6-8), with a reason in the popup.
  {
    name: 'rich card',
    matches: sel('card'),
    why: 'an interactive card (weather, …): data mixed with control labels, one reader per card type would be needed (decision 6)',
    seenIn: f('sources'),
    holdsText: true,
    reason: 'card',
  },
  {
    name: 'generated image',
    // The whole component: the image, its Edit button and overflow menu (image-gen, turn 2), and
    // anything else the site shows over it. In the B17 run (18:57) the turn read as editing hints
    // ("Editing is now more precise…", "Edit"); the fixture, saved later, has only the Edit button,
    // so where the other hints sat is not known (see 'image suggestions'). Before 'inserted image'
    // so the single-image inside it is not what matches.
    matches: sel('generated-image'),
    why: 'an image the site generated as the answer; read as one constant placeholder (never its alt text, buttons or hints), so a later turn that refers to it still makes sense',
    seenIn: f('image-gen'),
    holdsText: true,
    reason: 'image',
    placeholder: GENERATED_IMAGE_PLACEHOLDER,
  },
  {
    name: 'inserted image',
    matches: sel('single-image'),
    why: 'an image the site inserted into the answer, with its caption and credit; images are out of scope (decisions 4 and 7)',
    seenIn: f('prose', 'stopped'),
    holdsText: true,
    reason: 'image',
  },
  {
    name: 'code the model ran',
    // A code block with a result divider, which only code the model ran has: its code, the divider,
    // then its output (`code-result-container`), all inside this one `code-block`, so excluding the
    // block covers the output too. Decided PER CODE BLOCK, never per answer: capture 6a
    // (`ran-code`, 2026-12-04) has ran code and an ordinary code block in the same answer, and the
    // ordinary one must still be read. Structural, so it does not depend on "Show code", which only
    // flips `display` (decision 8: never key off view state). Confirmed in two captures.
    matches: (el) => el.tagName.toLowerCase() === 'code-block' && el.querySelector('.code-result-divider') !== null,
    why: "the model's own working, like thinking, plus its output; hidden until asked for (decision 8)",
    seenIn: f('math', 'ran-code'),
    holdsText: true,
    reason: 'ran-code',
  },
  // Present, but empty in every fixture. Kept because each is a place where non-answer text appears.
  {
    name: 'thinking panel',
    matches: sel('thinking-overlay'),
    why: "the model's thoughts: its scratchpad, not its answer (decision 3)",
    seenIn: f('code', 'math', 'stopped'),
    holdsText: false,
    reason: 'thinking',
  },
  { name: 'sources list', matches: sel('sources-list'), why: 'the list of sources under an answer', seenIn: f('code', 'sources'), holdsText: false },
  { name: 'source footnote', matches: sel('source-footnote'), why: 'an inline citation marker inside a paragraph', seenIn: f('attachment', 'sources'), holdsText: false },
  { name: 'overview carousel', matches: sel('overview-carousel'), why: 'a carousel of search results above an answer', seenIn: f('sources', 'three-turns'), holdsText: false },
  { name: 'copy button', matches: sel('copy-button'), why: 'the copy control of an answer', seenIn: f('code', 'table'), holdsText: false },
  { name: 'message actions', matches: sel('message-actions'), why: 'the action bar under an answer (rate, share, copy, redo)', seenIn: f('code', 'table'), holdsText: false },
  { name: 'memories banner', matches: sel('sensitive-memories-banner'), why: 'a notice about saved memories', seenIn: f('code', 'stopped'), holdsText: false },
  {
    name: 'info disclaimers',
    matches: sel('election-info-disclaimer, finance-info-disclaimer'),
    why: 'topic notices (elections, finance) the site adds to some answers',
    seenIn: f('code', 'stopped'),
    holdsText: false,
  },
  {
    name: 'plan notices',
    matches: sel('freemium-rag-disclaimer, freemium-file-upload-near-quota-disclaimer, freemium-file-upload-quota-exceeded-disclaimer'),
    why: 'notices about the account plan and upload quota',
    seenIn: f('code', 'stopped'),
    holdsText: false,
  },
  {
    name: 'image suggestions',
    // Empty in the fixture. In the B17 run (18:57) the image turn read "You can also: / Create a
    // reusable style from this image" for a moment, and the debug log had one entry (not expanded).
    // INFERRED, not seen: this is the only element beside the image the reader did not know, and
    // the reader reads text inside an unknown element, which is exactly what that entry reports.
    // Live line B17c checks it while the hints show.
    matches: sel('elicitations'),
    why: "a slot beside a generated image, apparently for the site's suggestions ('You can also: …'), filled for a moment after the image appears",
    seenIn: f('image-gen'),
    holdsText: false,
  },
  { name: 'attachments', matches: sel('user-query-file-carousel'), why: 'the files attached to a question (their names, a preview); contents are never on the page', seenIn: f('attachment'), holdsText: false },
  { name: 'question buttons', matches: sel('.luminous-actions-container'), why: 'the icon buttons beside a question (copy, edit)', seenIn: f('code', 'stopped'), holdsText: false },
];

/**
 * Custom elements (site components) that the reader may read text from. Each was seen holding
 * answer or question text in the fixtures. Anything else that holds read text is "unfamiliar".
 */
export const KNOWN_COMPONENTS: ReadonlySet<string> = new Set([
  'user-query', // the question
  'user-query-content', // its body
  'model-response', // the answer
  'response-container', // its frame
  'model-response-content', // its body
  'structured-content-container', // around message-content
  'message-content', // the markdown panel's host
  'response-element', // the wrapper around every non-markdown component (code, table, …)
  'code-block', // an ordinary code block (code the model ran is an exclusion)
  'table-block', // a table
]);

/**
 * Not a Gemini app exclusion but the reader-wide HTML rule (nonText.ts): <style>, <script>,
 * <noscript> and <template> never hold readable text. Kept out of EXCLUSIONS because that list is of
 * site parts seen in fixtures, and the capture helper strips <style> and <script>, so no fixture
 * can show it. Named all the same, so the accounting reports it instead of calling it unread.
 */
export const NON_TEXT_EXCLUSION: Exclusion = {
  name: 'non-text element',
  matches: isNonText,
  why: 'style sheets, scripts, templates and script-off fallbacks: never readable text, on any site',
  seenIn: [],
  holdsText: false,
};

/** The exclusion `el` is, if any. */
export function exclusionOf(el: Element): Exclusion | null {
  if (isNonText(el)) return NON_TEXT_EXCLUSION;
  return EXCLUSIONS.find((e) => e.matches(el)) ?? null;
}

// ---------------------------------------------------------------------------------------------
// Reading

type Trace = Map<Node, string>;

const READ = 'read';
const FORMULA = 'formula';
/** Elements that are blocks of their own wherever they appear, so line text never swallows them. */
const NESTED = 'ul, ol, table, pre, code-block, .math-block, blockquote';
/** Elements that end a line of text, inside a list item or a cell. */
const LINE_BREAKS = /^(p|div|br|h[1-6]|li|section|tr|td|th)$/;
const INLINE_TAGS = /^(span|a|strong|b|em|i|u|s|code|sub|sup|mark|small|abbr|kbd|del|ins|time|label|font|br)$/;
// A seam is where excluded content or a block boundary was: a word boundary, unless whitespace or
// closing punctuation is already there. Built at run time; never a raw control character in source.
const SEAM = String.fromCharCode(1);

function collapse(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function resolveSeams(text: string): string {
  return text
    .replace(new RegExp(`${SEAM}+`, 'g'), SEAM)
    .replace(new RegExp(`\\s${SEAM}|${SEAM}(?=\\s)`, 'g'), (m) => m.replace(SEAM, ''))
    .replace(new RegExp(`${SEAM}(?=[,.;:!?)\\]])`, 'g'), '')
    .replace(new RegExp(SEAM, 'g'), ' ');
}

function normalizeCode(text: string): string {
  return text.replace(/\r\n?/g, '\n').replace(/^(?:[ \t]*\n)+/, '').replace(/\s+$/, '');
}

function markAll(el: Node, mark: string, trace?: Trace): void {
  if (!trace) return;
  if (el.nodeType === 3) {
    trace.set(el, mark);
    return;
  }
  for (const child of Array.from(el.childNodes)) markAll(child, mark, trace);
}

function isFormula(el: Element): boolean {
  return el.hasAttribute('data-math');
}

/** The formula (`[data-math]`) a node is in, or null. */
export function formulaRootAt(node: Node): Element | null {
  const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
  return el?.closest('[data-math]') ?? null;
}

/** A formula as the reader writes it in the message text (`$$…$$` for a math block, `$…$` inline). */
export function formulaSource(formula: Element): string {
  return formulaText(formula);
}

function formulaText(el: Element, trace?: Trace): string {
  markAll(el, FORMULA, trace);
  const tex = collapse(el.getAttribute('data-math') ?? '');
  return el.classList.contains('math-block') ? `$$${tex}$$` : `$${tex}$`;
}

/**
 * The text of `el` as one line of prose: formulas once, exclusions out (leaving a word boundary),
 * and every element matching NESTED skipped (the caller reads those as blocks of their own).
 */
function lineText(el: Element, trace?: Trace): string {
  let out = '';
  const walk = (node: Node): void => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 3) {
        out += child.textContent ?? '';
        if (trace) trace.set(child, READ);
        continue;
      }
      if (child.nodeType !== 1) continue;
      const e = child as Element;
      const excluded = exclusionOf(e);
      if (excluded) {
        markAll(e, `excluded ${excluded.name}`, trace);
        out += excluded.placeholder ? `${SEAM}${excluded.placeholder}${SEAM}` : SEAM;
      } else if (isFormula(e) && !e.classList.contains('math-block')) {
        out += formulaText(e, trace);
      } else if (e.matches(NESTED)) {
        out += SEAM; // read as its own block by readNested
      } else if (LINE_BREAKS.test(e.tagName.toLowerCase())) {
        out += SEAM;
        walk(e);
        out += SEAM;
      } else {
        walk(e);
      }
    }
  };
  walk(el);
  return collapse(resolveSeams(out));
}

function push(out: Block[], type: Block['type'], text: string): void {
  if (text) out.push({ type, text });
}

/** The blocks nested inside `el` that lineText skipped, in order, through any wrappers. */
function readNested(el: Element, out: Block[], trace?: Trace): void {
  for (const child of Array.from(el.children)) {
    if (exclusionOf(child)) continue; // already marked by lineText
    if (child.matches(NESTED)) readBlock(child, out, trace);
    else if (child.querySelector(NESTED)) readNested(child, out, trace);
  }
}

function readList(list: Element, out: Block[], trace?: Trace): void {
  for (const li of Array.from(list.children)) {
    if (li.tagName.toLowerCase() !== 'li') {
      readBlock(li, out, trace);
      continue;
    }
    push(out, 'list-item', withListMarker(li, lineText(li, trace)));
    readNested(li, out, trace);
  }
}

function readTable(table: Element, out: Block[], trace?: Trace): void {
  for (const row of Array.from(table.querySelectorAll('tr'))) {
    if (row.closest('table') !== table) continue; // a nested table's rows are read when it is reached
    const cells = Array.from(row.children).filter((c) => /^(td|th)$/i.test(c.tagName));
    const values = cells.map((c) => lineText(c, trace));
    if (values.some(Boolean)) push(out, 'list-item', values.join(' | ').trim());
    for (const cell of cells) readNested(cell, out, trace);
  }
}

function readCode(pre: Element, out: Block[], trace?: Trace): void {
  markAll(pre, READ, trace);
  pre.querySelectorAll(NON_TEXT_SELECTOR).forEach((n) => markAll(n, `excluded ${NON_TEXT_EXCLUSION.name}`, trace));
  push(out, 'code', normalizeCode(readableText(pre)));
}

function isInline(el: Element): boolean {
  if (exclusionOf(el)) return false;
  if (isFormula(el)) return !el.classList.contains('math-block');
  return INLINE_TAGS.test(el.tagName.toLowerCase()) && !el.querySelector(`${NESTED}, p, div, h1, h2, h3, h4, h5, h6`);
}

/** One element at block level. */
function readBlock(el: Element, out: Block[], trace?: Trace): void {
  const excluded = exclusionOf(el);
  if (excluded) {
    markAll(el, `excluded ${excluded.name}`, trace);
    if (excluded.placeholder) push(out, 'paragraph', excluded.placeholder);
    return;
  }
  const tag = el.tagName.toLowerCase();

  if (isFormula(el) && el.classList.contains('math-block')) return push(out, 'paragraph', formulaText(el, trace));
  if (tag === 'p') {
    push(out, 'paragraph', lineText(el, trace));
    return readNested(el, out, trace);
  }
  if (/^h[1-6]$/.test(tag)) return push(out, 'heading', lineText(el, trace));
  if (tag === 'ul' || tag === 'ol') return readList(el, out, trace);
  if (tag === 'table') return readTable(el, out, trace);
  if (tag === 'pre') return readCode(el, out, trace);
  if (tag === 'blockquote') {
    push(out, 'blockquote', lineText(el, trace));
    return readNested(el, out, trace);
  }
  readContainer(el, out, trace);
}

/**
 * A container's children in order. Text and inline elements next to each other form a paragraph
 * (nothing beside a block is dropped); every other element is read as a block.
 */
function readContainer(el: Element, out: Block[], trace?: Trace): void {
  let run = '';
  const flush = () => {
    push(out, 'paragraph', collapse(resolveSeams(run)));
    run = '';
  };
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3) {
      run += node.textContent ?? '';
      if (trace && (node.textContent ?? '').trim()) trace.set(node, READ);
      continue;
    }
    if (node.nodeType !== 1) continue;
    const child = node as Element;
    const excluded = exclusionOf(child);
    if (excluded) {
      markAll(child, `excluded ${excluded.name}`, trace);
      if (excluded.placeholder) {
        flush();
        push(out, 'paragraph', excluded.placeholder);
      } else {
        run += SEAM;
      }
    } else if (isInline(child)) {
      run += isFormula(child) ? formulaText(child, trace) : `${SEAM}${lineText(child, trace)}${SEAM}`;
    } else {
      flush();
      readBlock(child, out, trace);
    }
  }
  flush();
}

/** An answer (`model-response`, the widest answer element) as ordered blocks. */
export function answerBlocks(response: Element, trace?: Trace): Block[] {
  const out: Block[] = [];
  readContainer(response, out, trace);
  return out;
}

/**
 * A question (`user-query`) as paragraphs: one `p.query-text-line` per line, a blank line (an empty
 * line) separating paragraphs, line breaks inside a paragraph kept. The hidden label is excluded.
 */
export function userBlocks(query: Element, trace?: Trace): Block[] {
  const lines: string[] = [];
  const visit = (el: Element): void => {
    for (const child of Array.from(el.children)) {
      const excluded = exclusionOf(child);
      if (excluded) markAll(child, `excluded ${excluded.name}`, trace);
      else if (child.matches('p.query-text-line')) lines.push(lineText(child, trace));
      else visit(child);
    }
  };
  visit(query);
  const out: Block[] = [];
  const paragraphs: string[][] = [[]];
  for (const line of lines) {
    if (line) paragraphs[paragraphs.length - 1]!.push(line);
    else if (paragraphs[paragraphs.length - 1]!.length > 0) paragraphs.push([]);
  }
  for (const p of paragraphs) push(out, 'paragraph', p.join('\n'));
  return out;
}

// ---------------------------------------------------------------------------------------------
// Around a selection

/** The nearest excluded part that `node` is inside (up to, not past, `within`), or null. */
export function exclusionAt(node: Node, within: Element | null = null): Exclusion | null {
  for (let el = node.nodeType === 1 ? (node as Element) : node.parentElement; el && el !== within; el = el.parentElement) {
    const excluded = exclusionOf(el);
    if (excluded) return excluded;
  }
  return null;
}

const PARAGRAPH_ELEMENTS = 'pre, .math-block, tr, li, p, h1, h2, h3, h4, h5, h6, blockquote';

/**
 * The block element of an answer around `node`, read the way it is indexed: a code block's `pre`, a
 * display formula, a table ROW (a row is one indexed block), a list item (its paragraphs are one
 * item), or a paragraph, heading or quote. Null outside one.
 */
export function paragraphElementFor(node: Node): Element | null {
  const start = node.nodeType === 1 ? (node as Element) : node.parentElement;
  const el = start?.closest(PARAGRAPH_ELEMENTS) ?? null;
  if (!el) return null;
  const tag = el.tagName.toLowerCase();
  if (tag === 'p') {
    // A paragraph inside a list item is part of that item's one block.
    const li = el.parentElement?.closest('li, model-response');
    if (li && li.tagName.toLowerCase() === 'li') return li;
  }
  return el;
}

/** The text of an element from paragraphElementFor, exactly as the reader puts it in its block. */
export function paragraphText(el: Element): string {
  const tag = el.tagName.toLowerCase();
  if (tag === 'pre') return normalizeCode(readableText(el));
  if (isFormula(el) && el.classList.contains('math-block')) return formulaText(el);
  if (tag === 'tr') {
    const cells = Array.from(el.children).filter((c) => /^(td|th)$/i.test(c.tagName));
    return cells
      .map((c) => lineText(c))
      .join(' | ')
      .trim();
  }
  return lineText(el);
}

// ---------------------------------------------------------------------------------------------
// Accounting

export interface TextAccount {
  /** 'read', 'formula', 'excluded <name>', 'unread', or 'unfamiliar <tag>'. */
  mark: string;
  length: number;
  /** Where it is, by structure only (tags and first class), never text. */
  path: string;
  /** The text node itself, so a test can ask exactly which element it is in. Never logged. */
  node: Node;
}

function pathOf(node: Node, root: Element): string {
  const parts: string[] = [];
  for (let el = node.parentElement; el && el !== root.parentElement; el = el.parentElement) {
    const cls = firstClass(el);
    parts.unshift(`${el.tagName.toLowerCase()}${cls ? `.${cls}` : ''}`);
  }
  return parts.join(' > ');
}

function unfamiliarAncestor(node: Node, root: Element): string | null {
  for (let el = node.parentElement; el && el !== root.parentElement; el = el.parentElement) {
    const tag = el.tagName.toLowerCase();
    if (tag.includes('-') && !KNOWN_COMPONENTS.has(tag)) return tag;
  }
  return null;
}

function account(root: Element, read: (root: Element, trace: Trace) => void): TextAccount[] {
  const trace: Trace = new Map();
  read(root, trace);
  const result: TextAccount[] = [];
  const walk = (node: Node): void => {
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType === 1) walk(child);
      else if (child.nodeType === 3 && (child.textContent ?? '').trim()) {
        let mark = trace.get(child) ?? 'unread';
        if (mark === READ || mark === FORMULA) {
          const unfamiliar = unfamiliarAncestor(child, root);
          if (unfamiliar) mark = `unfamiliar ${unfamiliar}`;
        }
        result.push({ mark, length: (child.textContent ?? '').trim().length, path: pathOf(child, root), node: child });
      }
    }
  };
  walk(root);
  return result;
}

/** What happened to every piece of text in an answer when it was read. */
export function accountAnswer(response: Element): TextAccount[] {
  return account(response, (root, trace) => void answerBlocks(root, trace));
}

/** What happened to every piece of text in a question when it was read. */
export function accountUser(query: Element): TextAccount[] {
  return account(query, (root, trace) => void userBlocks(root, trace));
}
