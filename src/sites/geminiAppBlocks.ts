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
// The 2026-12 layout (seen from 2026-12-16; fixtures gemini-app-2026-12-*.html). The same walker
// reads it: the custom elements are gone, a message is a `section[data-test-id=…]`, the answer's text
// is inside `[data-model-response-turn-id]` (the answer body), and the site marks some of its own
// chrome with `data-hide-from-message-actions` / `data-suppress-highlight-to-ask`. Its parts are named
// exclusions like the old ones, each seen in a 2026-12 fixture. Classes there are generated, so no
// rule for that layout uses a class. Text is only ever read from the DOM (textContent, walks): every
// turn has `content-visibility: auto`, so a turn off screen has no rendered text at all.
//
// Nothing here changes the page.

import type { Block } from '../rag/types';
import { withListMarker } from './listMarkers';
import { acrossCellsOfOneRow, cellSeparator, comparePoints, selectedText, trimToReadable } from './formulaSelection';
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
  /**
   * Set when it sits inside a sentence (a source's name), so a highlight that starts or ends in it is
   * a highlight of the sentence around it (adjustSelectionAroundChips).
   */
  inSentence?: true;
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
    inSentence: true,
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
    // The 2026-12 layout (v12 Task 15b item 2; 2026-12-ran-code, closed, and 2026-12-ran-code-open, the
    // same answer opened): `div[data-testid="ice-code-block"]` holds the "Show code" toggle (a button,
    // its text "Show code" plus the icon name "code"), then the code (`[data-testid="code-block"]`, the
    // same as an ordinary block, so never the key) and its output (a `Code output` region). The whole
    // part is in the page open or closed; only `aria-hidden`, `inert` and `aria-expanded` change, and
    // nothing here reads them. An ordinary code block is not inside one, so this is still per block.
    matches: (el) =>
      (el.tagName.toLowerCase() === 'code-block' && el.querySelector('.code-result-divider') !== null) || el.matches('[data-testid="ice-code-block"]'),
    why: "the model's own working, like thinking, plus its output and the toggle that shows it; hidden until asked for (decision 8)",
    seenIn: f('math', 'ran-code', '2026-12-ran-code', '2026-12-ran-code-open'),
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

  // The 2026-12 layout. Every selector below was read off the 2026-12 fixtures; none uses a class.
  {
    name: 'response action bar',
    matches: sel('[data-testid="chat-response-action-bar"]'),
    why: 'the buttons under an answer (good, bad, redo, copy, more); their icon names are text ("thumb_up")',
    seenIn: f('2026-12-content', '2026-12-stopped', '2026-12-sources', '2026-12-sources-reloaded'),
    holdsText: true,
  },
  {
    name: 'question actions',
    matches: sel('[data-testid="user-turn-actions"]'),
    why: 'the copy and edit buttons beside a question; their icon names are text ("content_copy", "edit")',
    seenIn: f('2026-12-content', '2026-12-stopped', '2026-12-sources', '2026-12-streaming'),
    holdsText: true,
  },
  {
    name: 'status notice',
    // Inside the answer body, after its text. The site marks it as not answer text
    // (`data-suppress-highlight-to-ask`); `role="status"` is what sets it apart from the code label,
    // which carries the same marker. Only "You stopped this response" was seen; any other status line
    // here would be about the answer too, never part of it. Decision 11: it only ever drives a note.
    matches: sel('[data-suppress-highlight-to-ask][role="status"]'),
    why: 'the "You stopped this response" line inside the answer body (a stopped answer is otherwise read like any other)',
    seenIn: f('2026-12-stopped'),
    holdsText: true,
  },
  {
    name: 'code label and buttons',
    matches: sel('[data-testid="code-block"] > [data-suppress-highlight-to-ask]'),
    why: 'the language label ("Python") and the download and copy buttons above a code block',
    seenIn: f('2026-12-content'),
    holdsText: true,
  },
  {
    name: 'citation chip',
    // `span[data-hide-from-message-actions] > button`, inside a paragraph, whatever its parent: right
    // after streaming that is a `[data-stream-block="inline_citations"]`, but a reload drops every
    // `data-stream-*` attribute and the wrapper with it (live check G6: the rule was keyed on the
    // wrapper, so every chip of a reloaded chat was read). Narrow on purpose: the site's marker alone,
    // without a button in it, is an inference. Before 'list marker', so a chip directly in a list item
    // is a chip.
    matches: (el) => el.matches('span[data-hide-from-message-actions]') && Array.from(el.children).some((c) => c.tagName.toLowerCase() === 'button'),
    why: 'a cited source\'s short name (a site name) placed inside a paragraph; read, it would be glued into the sentence',
    seenIn: f('2026-12-sources', '2026-12-sources-reloaded'),
    holdsText: true,
    inSentence: true,
  },
  {
    name: 'list marker',
    // The bullet (an svg) or the number ("1.") drawn beside a list item. The reader writes its own
    // marker from the list (listMarkers.ts), as on every site, so this one is left out.
    matches: (el) => el.matches('[data-hide-from-message-actions]') && el.parentElement?.tagName.toLowerCase() === 'li',
    why: "a list item's bullet or number, drawn by the site; the reader writes the marker itself",
    seenIn: f('2026-12-content', '2026-12-sources', '2026-12-sources-reloaded'),
    holdsText: true,
  },
  {
    name: 'question expand toggle',
    // A long question is drawn cut short with this button under it; its text is the icon name
    // ("keyboard_arrow_down"). The question's whole text is in its lines either way.
    matches: sel('[data-testid="user-prompt-collapse-toggle"]'),
    why: 'the "Expand" button under a long question; its icon name is text ("keyboard_arrow_down")',
    seenIn: f('2026-12-ran-code', '2026-12-ran-code-open'),
    holdsText: true,
  },
  {
    name: 'table options',
    matches: sel('[data-testid="table-more-options-button"]'),
    why: 'the "More options" button under a table; its icon name is text ("more_horiz")',
    seenIn: f('2026-12-content'),
    holdsText: true,
  },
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

/** The answer body of the 2026-12 layout: the answer's own text, and the element that names its id. */
export const ANSWER_BODY = '[data-model-response-turn-id]';
/** An answer in the 2026-12 layout. */
export const ANSWER_SECTION = 'section[data-test-id="model-response"]';
/** A question in the 2026-12 layout. */
export const QUESTION_SECTION = 'section[data-test-id="user-query"]';

/**
 * The 2026-12 layout: whatever sits in an answer's section beside its body, other than the named parts
 * (the action bar). In the fixtures nothing else is there. Something new beside the body (a thinking
 * panel, a version switcher: neither captured) is far more likely site chrome than answer text, and
 * thinking must never be read (decision 3), so it is LEFT OUT, by this named rule, and the debug log
 * reports it (geminiApp.ts, getUnrecognizedRowIds) so the layout can be captured. Kept out of
 * EXCLUSIONS because no fixture shows it, like NON_TEXT_EXCLUSION.
 *
 * Only once the section HAS its body: before the answer id arrives (partway through writing) the body
 * cannot be told from anything else, and what the section holds then is not known (not captured). That
 * turn is unfinished, so nothing in it is read or explained either way.
 */
export const OUTSIDE_ANSWER_BODY: Exclusion = {
  name: 'outside the answer body',
  matches: (el) => {
    const section = el.parentElement;
    if (!section?.matches(ANSWER_SECTION) || el.matches(ANSWER_BODY)) return false;
    return Array.from(section.children).some((c) => c.matches(ANSWER_BODY));
  },
  why: "anything in an answer's section beside the answer body and its action bar: never seen, so left out and reported",
  seenIn: [],
  holdsText: false,
};

/** The exclusion `el` is, if any. */
export function exclusionOf(el: Element): Exclusion | null {
  if (isNonText(el)) return NON_TEXT_EXCLUSION;
  return EXCLUSIONS.find((e) => e.matches(el)) ?? (OUTSIDE_ANSWER_BODY.matches(el) ? OUTSIDE_ANSWER_BODY : null);
}

// ---------------------------------------------------------------------------------------------
// Reading

type Trace = Map<Node, string>;

const READ = 'read';
const FORMULA = 'formula';
/** Elements that are blocks of their own wherever they appear, so line text never swallows them. */
const NESTED = 'ul, ol, table, pre, code-block, [data-testid="code-block"], .math-block, div[data-math], blockquote';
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

/**
 * Display math, a block of its own: a `div` formula. The old layout's `div.math-block` and the 2026-12
 * layout's `div[data-math]` (whose MathML says `display="block"`); every inline formula in every fixture
 * is a `span` (checked by a test over all of them).
 */
function isDisplayFormula(el: Element): boolean {
  return isFormula(el) && (el.classList.contains('math-block') || el.tagName.toLowerCase() === 'div');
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
  return isDisplayFormula(el) ? `$$${tex}$$` : `$${tex}$`;
}

/**
 * The text of `el` as one line of prose: formulas once, exclusions out (leaving a word boundary),
 * and every element matching NESTED skipped (the caller reads those as blocks of their own). `raw`:
 * the text as it is, seams unresolved and nothing trimmed, for a caller that keeps building the line.
 */
function lineText(el: Element, trace?: Trace, raw = false): string {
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
      } else if (isFormula(e) && !isDisplayFormula(e)) {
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
  return raw ? out : collapse(resolveSeams(out));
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
  if (isFormula(el)) return !isDisplayFormula(el);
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

  if (isDisplayFormula(el)) return push(out, 'paragraph', formulaText(el, trace));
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
  // The 2026-12 layout splits a sentence into spans whose edges can fall inside a word
  // (`[data-stream-chunk]`), and a reload drops that attribute, so there an inline element is joined as
  // it is drawn: it never adds a word boundary. The old layout's inline parts are separate pieces.
  const joinsInline = el.closest(`${ANSWER_SECTION}, ${QUESTION_SECTION}`) !== null;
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
      if (isFormula(child)) run += formulaText(child, trace);
      else if (child.tagName.toLowerCase() === 'br') run += SEAM;
      else if (joinsInline) run += lineText(child, trace, true);
      else run += `${SEAM}${lineText(child, trace)}${SEAM}`;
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
 * A line of a 2026-12 question: one `p` per typed line, its text exactly as typed (the bubble is
 * `white-space: pre-wrap`), so its indentation is in the text
 * (gemini-app-2026-12-multiline-question.html). How an empty line is drawn was not captured: an empty
 * `p`, the one shape that fits, separates paragraphs as in the old layout.
 */
const NEW_QUESTION_LINE = '[data-testid="user-prompt-bubble"] > [data-testid="user-prompt-content"] > p';
/** A line of a question in either layout (the old one: `p.query-text-line`). */
const QUESTION_LINE = `p.query-text-line, ${NEW_QUESTION_LINE}`;

/** One typed line: the spaces and tabs it starts with are kept (code pasted into a question), the rest is prose. */
function typedLine(text: string): string {
  const rest = collapse(text);
  return rest ? `${/^[^\S\r\n]*/.exec(text)![0].replace(/\u00a0/g, ' ')}${rest}` : '';
}

/** A question's line as it is read. The old layout's lines are collapsed, as they always were. */
function questionLine(line: Element, trace?: Trace): string {
  return line.matches(NEW_QUESTION_LINE) ? typedLine(resolveSeams(lineText(line, trace, true))) : lineText(line, trace);
}

/**
 * A question (`user-query`, or the 2026-12 question section) as paragraphs: one line element per line,
 * a blank line (an empty line) separating paragraphs, line breaks inside a paragraph kept, and in the
 * 2026-12 layout each line's indentation. The hidden
 * label and the question's buttons are excluded.
 */
export function userBlocks(query: Element, trace?: Trace): Block[] {
  const lines: string[] = [];
  const visit = (el: Element): void => {
    for (const child of Array.from(el.children)) {
      const excluded = exclusionOf(child);
      if (excluded) markAll(child, `excluded ${excluded.name}`, trace);
      else if (child.matches(QUESTION_LINE)) lines.push(questionLine(child, trace));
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

/**
 * The excluded part that `node` is inside (up to, not past, `within`), or null: the nearest one, unless
 * an enclosing part has a popup reason and the nearest has none. A code label inside code the model ran
 * is then that code's ("Python" there gets the ran-code reason, Task 15b fix 3), as the accounting already
 * marks everything under the outer part.
 */
export function exclusionAt(node: Node, within: Element | null = null): Exclusion | null {
  let nearest: Exclusion | null = null;
  for (let el = node.nodeType === 1 ? (node as Element) : node.parentElement; el && el !== within; el = el.parentElement) {
    const excluded = exclusionOf(el);
    if (!excluded) continue;
    if (excluded.reason) return excluded;
    nearest ??= excluded;
  }
  return nearest;
}

const PARAGRAPH_ELEMENTS = 'pre, .math-block, div[data-math], tr, li, p, h1, h2, h3, h4, h5, h6, blockquote';

/**
 * The block element of an answer around `node`, read the way it is indexed: a code block's `pre`, a
 * display formula, a table ROW (a row is one indexed block, whatever its cells hold), a list item (its
 * paragraphs are one item), or a paragraph, heading or quote. Null outside one.
 */
export function paragraphElementFor(node: Node): Element | null {
  const start = node.nodeType === 1 ? (node as Element) : node.parentElement;
  const el = start?.closest(PARAGRAPH_ELEMENTS) ?? null;
  if (!el) return null;
  const tag = el.tagName.toLowerCase();
  if (tag === 'p') {
    // A paragraph inside a list item is part of that item's one block, and one inside a table cell
    // (every cell of the 2026-12 layout holds a `p`) is part of its row's.
    const holder = el.parentElement?.closest(`li, tr, model-response, ${ANSWER_SECTION}`);
    const holderTag = holder?.tagName.toLowerCase();
    if (holder && (holderTag === 'li' || holderTag === 'tr')) return holder;
  }
  return el;
}

/** The text of an element from paragraphElementFor, exactly as the reader puts it in its block. */
export function paragraphText(el: Element): string {
  const tag = el.tagName.toLowerCase();
  if (tag === 'pre') return normalizeCode(readableText(el));
  if (isDisplayFormula(el)) return formulaText(el);
  if (tag === 'tr') {
    const cells = Array.from(el.children).filter((c) => /^(td|th)$/i.test(c.tagName));
    return cells
      .map((c) => lineText(c))
      .join(' | ')
      .trim();
  }
  return lineText(el);
}

interface ExcludedPart {
  element: Element;
  exclusion: Exclusion;
}

const MESSAGE_ELEMENT = `user-query, model-response, ${QUESTION_SECTION}, ${ANSWER_SECTION}`;

/**
 * The nearest excluded part around an element, up to its message. `known` remembers the answer for every
 * element on the way: a selection of a long answer has thousands of text nodes under the same few parents.
 */
function excludedPartAt(node: Node, known: Map<Element, ExcludedPart | null> = new Map()): ExcludedPart | null {
  const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
  if (!el) return null;
  let found = known.get(el);
  if (found === undefined) {
    const exclusion = exclusionOf(el);
    found = exclusion ? { element: el, exclusion } : el.matches(MESSAGE_ELEMENT) || !el.parentElement ? null : excludedPartAt(el.parentElement, known);
    known.set(el, found);
  }
  return found;
}

/** What a selection covers, for the functions below. */
interface SelectionReading {
  /** Its text without any excluded part, written as the reader writes it. */
  text: string;
  /** The text nodes of excluded parts it covers (at least one non-space character of each). */
  excluded: Text[];
  /** How many whole formulas it covers, each written once as its source. */
  formulas: number;
  /** How many hidden copies (MathML, TeX) of partly selected formulas it dropped; the Range's own text has them. */
  copies: number;
  /** How many lines (blocks) its text has. */
  lines: number;
}

/** The glyphs of a formula: the part of it that is drawn (beside its MathML and TeX copies). */
const FORMULA_GLYPHS = '[aria-hidden="true"]';

/** The text nodes under `root` that come right after a `<br>`, which holds no text of its own. */
function textAfterBreaks(root: Node): Set<Node> {
  const out = new Set<Node>();
  if (root.nodeType !== 1 || !(root as Element).querySelector('br')) return out;
  const walker = root.ownerDocument!.createTreeWalker(root, 5 /* NodeFilter.SHOW_ELEMENT | SHOW_TEXT */);
  let broke = false;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === 1) broke ||= (n as Element).tagName.toLowerCase() === 'br';
    else if (broke) {
      out.add(n);
      broke = false;
    }
  }
  return out;
}

/**
 * The element whose edges separate words around `node`, as the reader reads them: inside a block the
 * nearest one of lineText's LINE_BREAKS; outside any, the nearest element that is not inline (readContainer).
 */
function lineElementAt(node: Node, inBlock: boolean): Element | null {
  for (let el = node.parentElement; el; el = el.parentElement) {
    const tag = el.tagName.toLowerCase();
    if (inBlock ? LINE_BREAKS.test(tag) : !INLINE_TAGS.test(tag)) return el;
  }
  return null;
}

/**
 * A selection's text as the reader would write it. A browser's selection text holds everything drawn in
 * it, so a source chip's name, a code label or an action bar's icon names come with the words (live
 * check G6: "ahead of 2027:CarDekho"), and nothing the reader leaves out of a message can keep them out
 * of a highlight. Here each is dropped, leaving a word boundary; each block (paragraphElementFor) is a
 * line, table cells are separated as in a row's block, code keeps its whitespace. Inside a block a `<br>`
 * and the edges of a paragraph, an item or a cell separate words, as in lineText (a `<br>` in code is a
 * line break). A formula whose glyphs
 * are all selected is its source; a part of one is only the glyphs that were selected (claude.ts does the
 * same). A list item's own drawn number is kept, since the reader writes one there too.
 */
function readSelection(range: Range): SelectionReading {
  const pieces = selectedText(range);
  const excluded: Text[] = [];
  const parts = new Map<Element, ExcludedPart | null>();
  const whole = new Set<Node>(pieces.filter((p) => p.text === p.node.data).map((p) => p.node));
  const fullyCovered = (formula: Element): boolean => {
    const walker = formula.ownerDocument.createTreeWalker(formula.querySelector(FORMULA_GLYPHS) ?? formula, 4 /* NodeFilter.SHOW_TEXT */);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n.textContent ?? '').trim() && !whole.has(n)) return false;
    return true;
  };
  const written = new Set<Element>();
  let copies = 0;
  const lines: string[] = [];
  let line = '';
  let block: Element | null = null;
  let part: Element | null = null; // the line element inside the block (lineElementAt)
  let cell: Element | null = null; // and the table cell
  const afterBreak = textAfterBreaks(range.commonAncestorContainer);
  let broke = false; // a `<br>` since the last text written
  const endLine = () => {
    const text = block?.tagName.toLowerCase() === 'pre' ? line.replace(/^(?:[ \t]*\n)+/, '').replace(/\s+$/, '') : collapse(resolveSeams(line));
    if (text.trim()) lines.push(text);
    line = '';
  };

  for (const { node, text } of pieces) {
    const found = excludedPartAt(node, parts);
    let piece = text;
    if (found) {
      const marker = found.exclusion.name === 'list marker';
      if (!marker && found.exclusion !== NON_TEXT_EXCLUSION && text.trim()) excluded.push(node);
      piece = marker ? `${text}${SEAM}` : SEAM;
    }
    // An excluded part belongs to the block it sits in (a chip to its paragraph, a marker to its item),
    // never to a block inside it: the `pre` of code the model ran is not code to keep verbatim, and its
    // seams would stay in the text as control characters (Task 15b item 2).
    const at = paragraphElementFor(found ? found.element : node);
    const inCode = at?.tagName.toLowerCase() === 'pre';
    if (at !== block) {
      if (!inCode && !piece.replace(SEAM, '').trim()) continue; // the space (or an excluded part) between two blocks
      endLine();
      block = at;
      part = null;
      cell = null;
      broke = false;
    }
    broke ||= afterBreak.has(node);
    const formula = found ? null : formulaRootAt(node);
    if (formula) {
      if (fullyCovered(formula)) {
        if (written.has(formula)) continue;
        written.add(formula);
        piece = formulaSource(formula);
      } else if (!node.parentElement?.closest(FORMULA_GLYPHS)) {
        if (text.trim()) copies++; // the Range's own text would hold this copy too (Task 15, I2)
        continue; // the MathML or TeX copy of a formula that is only partly selected
      }
    }
    if (!inCode && !found && text.trim()) {
      const here = lineElementAt(formula ?? node, block !== null);
      const hereCell = block?.tagName.toLowerCase() === 'tr' ? (node.parentElement?.closest('td, th') ?? null) : null;
      if (cell && hereCell !== cell) line += hereCell ? cellSeparator(cell, hereCell) : ' | '; // an empty cell keeps its slot
      else if (part && here !== part) line += SEAM;
      part = here;
      cell = hereCell;
    }
    if (broke) line += inCode ? '\n' : SEAM;
    broke = false;
    line += piece;
  }
  endLine();
  return { text: lines.join('\n').trim(), excluded, formulas: written.size, copies, lines: lines.length };
}

/**
 * A selection inside a 2026-12 question, line by line: `text` is what is selected, with its line breaks
 * and indentation (the browser puts an empty line between two lines, and the caller trims the first line's
 * indentation); `paragraph` is the paragraph or paragraphs it is in, exactly as userBlocks reads them.
 * Null anywhere else.
 */
export function questionSelection(range: Range): { text: string; paragraph: string } | null {
  const common = range.commonAncestorContainer;
  const query = (common.nodeType === 1 ? (common as Element) : common.parentElement)?.closest(QUESTION_SECTION);
  if (!query) return null;
  const lines = Array.from(query.querySelectorAll(NEW_QUESTION_LINE));
  const selected = lines.map(() => '');
  for (const { node, text } of selectedText(range)) {
    const i = lines.findIndex((l) => l.contains(node));
    if (i !== -1 && !exclusionAt(node, query)) selected[i] += text;
  }
  let first = selected.findIndex((t) => t.trim());
  if (first === -1) return null;
  let last = selected.length - 1;
  while (!selected[last]!.trim()) last--;
  const joinLines = (texts: string[]) => texts.join('\n').replace(/\n{3,}/g, '\n\n');
  // Part of the first line, from its middle: no indentation of its own.
  if (!(lines[first]!.textContent ?? '').startsWith(selected[first]!)) selected[first] = selected[first]!.trimStart();
  const text = joinLines(selected.slice(first, last + 1).map(typedLine));

  const read = lines.map((l) => questionLine(l));
  while (read[first - 1]) first--;
  while (read[last + 1]) last++;
  return { text, paragraph: joinLines(read.slice(first, last + 1)) };
}

/**
 * A selection across blocks of an answer as its <paragraph> (Task 15 P): the cleaned text even when
 * nothing was cleaned, one line per block, code verbatim, the same layout as ChatGPT's and claude.ai's.
 */
export function selectionLines(range: Range): string | null {
  return readSelection(range).text || null;
}

/**
 * The selection's text as the highlight and the quote send it: without the excluded parts it covers
 * (readSelection), with each whole formula written once as its source, and one line per block. Null when
 * it covers none of those, lies inside one block and so needs no cleaning (the browser's own selection
 * text is then right), or covers nothing else. A selection across cells of one table row is one block
 * (the row) but is always its cleaned row, cells joined with ' | ' (Task 15c fix 2, as on claude.ai and
 * ChatGPT): the browser's text has tabs between the cells. Inside one cell it is the browser's text.
 *
 * Across blocks the reader's lines are used even when nothing was cleaned (Task 15b item 3): the
 * browser's own text puts an empty line after a block with a margin, and in the 2026-12 layout every list
 * item holds a `<p>`, so two items came out as "legs.\n\nc represents the" where claude.ai gives one line
 * per item. This is also exactly the multi-block <paragraph> (selectionLines). Not inside a question:
 * there the browser's text keeps the lines as typed (a 2026-12 question's highlight is questionSelection).
 */
export function selectionWithoutExcluded(range: Range): string | null {
  const reading = readSelection(range);
  if (!reading.text) return null;
  if (reading.excluded.length > 0 || reading.formulas > 0 || reading.copies > 0) return reading.text;
  return (reading.lines > 1 || acrossCellsOfOneRow(range)) && !inQuestion(range) ? reading.text : null;
}

/** Whether a selection lies inside a question (either layout). */
function inQuestion(range: Range): boolean {
  const common = range.commonAncestorContainer;
  return ((common.nodeType === 1 ? (common as Element) : common.parentElement)?.closest(`user-query, ${QUESTION_SECTION}`) ?? null) !== null;
}

/**
 * A selection with an end inside a source chip, moved just outside it: the chip sits in a sentence, its
 * name is never read, so what was highlighted is the words around it. A selection that covers nothing but
 * excluded text is put inside the first such part instead, wherever its ends were, so it is answered with
 * that part's reason (an end just outside a chip would otherwise send the chip's name as the highlight).
 * `range` itself is never changed: the result is it, or a changed copy.
 */
export function adjustSelectionAroundChips(range: Range): Range {
  const chipAt = (node: Node): Element | null => {
    const found = node ? excludedPartAt(node) : null;
    return found?.exclusion.inSentence ? found.element : null;
  };
  const startChip = chipAt(range.startContainer);
  const endChip = chipAt(range.endContainer);
  const reading = readSelection(range);
  if (reading.excluded.length > 0 && !reading.text) {
    const first = reading.excluded[0]!;
    if (excludedPartAt(range.startContainer)) return range;
    const inside = range.cloneRange();
    inside.setStart(first, 0);
    return inside;
  }
  if (!startChip && !endChip) return range;
  const indexOf = (node: Node) => Array.from(node.parentNode!.childNodes).indexOf(node as ChildNode);
  const start = startChip ? { node: startChip.parentNode!, offset: indexOf(startChip) + 1 } : { node: range.startContainer, offset: range.startOffset };
  const end = endChip ? { node: endChip.parentNode!, offset: indexOf(endChip) } : { node: range.endContainer, offset: range.endOffset };
  if (comparePoints(start.node, start.offset, end.node, end.offset) >= 0) return range; // nothing left outside
  const adjusted = range.cloneRange();
  if (startChip) adjusted.setStartAfter(startChip);
  if (endChip) adjusted.setEndBefore(endChip);
  return adjusted;
}

/**
 * The selection the click reads (SiteAdapter.adjustSelection): adjustSelectionAroundChips, then an end that
 * still lies inside any excluded part (code the model ran, a card, an image, a label, a list marker, …)
 * moved onto the readable message text the selection holds (trimToReadable, v12 Task 15c fix 1). So a drag
 * from "Show code" into the next paragraph explains that paragraph's words, and only a selection that lies
 * wholly inside a part gets its reason.
 */
export function adjustSelectionAroundExcluded(range: Range): Range {
  const known = new Map<Element, ExcludedPart | null>(); // one walk up per parent, not per text node
  return trimToReadable(
    adjustSelectionAroundChips(range),
    (node) => excludedPartAt(node, known) !== null,
    (node) => node.parentElement?.closest(MESSAGE_ELEMENT) != null,
  );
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

/**
 * One step of a debug path, structure only: the tag, its first class when that is a name a person gave
 * (the old layout's; the 2026-12 layout's generated atomic classes, `x9f619` and the like, say nothing
 * and are left off), and the names (never the values) of its `data-*` attributes.
 */
export function stepOf(el: Element): string {
  const cls = firstClass(el);
  const named = cls && !/^x[0-9a-z]{4,}$/.test(cls) ? `.${cls}` : '';
  const data = Array.from(el.attributes, (a) => a.name).filter((n) => n.startsWith('data-')).sort();
  return `${el.tagName.toLowerCase()}${named}${data.length > 0 ? `[${data.join(' ')}]` : ''}`;
}

function pathOf(node: Node, root: Element): string {
  const parts: string[] = [];
  for (let el = node.parentElement; el && el !== root.parentElement; el = el.parentElement) parts.unshift(stepOf(el));
  return parts.join(' > ');
}

/**
 * `data-stream-block` values seen in the 2026-12 fixtures. The site tags each non-prose component of an
 * answer with one; a value nobody has looked at is the 2026-12 layout's "unfamiliar component". Only a
 * page that streamed the answer has them: a reload drops every `data-stream-*` attribute, so on a
 * reloaded page this check sees nothing, and an unknown component is noticed only if it holds a button, a
 * part the site marks, text under `aria-hidden` or an unknown role (below). Nothing that is READ may
 * depend on these attributes. OPEN: no reloaded capture shows what else would tell a new component apart.
 */
export const KNOWN_STREAM_BLOCKS: ReadonlySet<string> = new Set([
  'assistant_boq_bard_application_ast_Code', // a code block (gemini-app-2026-12-content.html)
  'assistant_boq_bard_application_ast_LatexBlock', // display math (gemini-app-2026-12-content.html)
  'inline_citations', // the wrapper of a citation chip (gemini-app-2026-12-sources.html)
]);

/**
 * Why text the reader READ is suspect, by structure, or null. The old layout: it sits inside a custom
 * element nobody has looked at. The 2026-12 layout has no custom elements, so there it is: inside a
 * stream block of an unknown kind, inside a part the site itself marks as not message text
 * (`data-hide-from-message-actions`, `data-suppress-highlight-to-ask`) that no exclusion names, or
 * inside a button. Such text is still read (an unfamiliar layout loses nothing live), but it fails
 * the tests and is reported by the debug log.
 */
function unfamiliarAncestor(node: Node, root: Element): string | null {
  for (let el = node.parentElement; el && el !== root.parentElement; el = el.parentElement) {
    const tag = el.tagName.toLowerCase();
    if (tag.includes('-') && !KNOWN_COMPONENTS.has(tag)) return tag;
    if (tag === 'button') return 'button';
    if (el.hasAttribute('data-hide-from-message-actions')) return '[data-hide-from-message-actions]';
    if (el.hasAttribute('data-suppress-highlight-to-ask')) return '[data-suppress-highlight-to-ask]';
    const stream = el.getAttribute('data-stream-block');
    if (stream !== null && !KNOWN_STREAM_BLOCKS.has(stream)) return '[data-stream-block] of an unknown kind';
  }
  return null;
}

/** Roles that read text sits under in the 2026-12 captures. */
const PLAIN_ROLES: ReadonlySet<string> = new Set(['presentation', 'group', 'region']);

/**
 * The 2026-12 layout's tripwire for chrome made of plain elements (the review's M4b), or null. That
 * layout has no custom elements, so `unfamiliarAncestor` cannot see a new control drawn as `div`s.
 * Text the reader READ (not a formula, whose glyphs are rightly `aria-hidden`) under
 * `aria-hidden="true"` is hidden from screen readers, so it is not what the answer says; under any
 * other role it is part of a control or a widget. No 2026-12 capture has either. The old layout is left
 * out ON PURPOSE: its own tripwire is the unknown custom tag, and there the real question text sits
 * under `aria-hidden="true"` and code under `role="text"` (gemini-app-stopped.html,
 * gemini-app-image-gen.html, the code fixtures), so this check would cry wolf on every old chat.
 * The role is shown when it is a plain keyword, never anything else.
 */
function hiddenOrControlAncestor(node: Node, root: Element): string | null {
  if (!root.matches(`${ANSWER_SECTION}, ${QUESTION_SECTION}`)) return null;
  for (let el = node.parentElement; el && el !== root.parentElement; el = el.parentElement) {
    if (el.getAttribute('aria-hidden') === 'true') return '[aria-hidden="true"]';
    const role = el.getAttribute('role');
    if (role !== null && !PLAIN_ROLES.has(role)) return /^[a-z]{1,20}$/.test(role) ? `[role="${role}"]` : '[role] of an unexpected format';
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
          const unfamiliar = unfamiliarAncestor(child, root) ?? (mark === READ ? hiddenOrControlAncestor(child, root) : null);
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
