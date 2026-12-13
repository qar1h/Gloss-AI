// What a claude.ai answer holds that is NOT the answer, as named data (v12 Task 0b), the way the
// Gemini app's reader names its exclusions (geminiAppBlocks.ts). Every selector here was read off a
// captured fixture, never guessed, and claudeToolUse.test.ts checks each one against the fixtures it
// names. Its accounting test walks every text node of every answer in every claude.ai fixture: each
// is inside a read body or inside one of these. Text that is neither fails that test, so a new kind
// of row shows up as a failure, not as index pollution (and live, as a structure-only warning).
//
// An answer (`[data-cds="AssistantMessage"]`) is read from its BODIES: its outer
// `[data-cds="Prose"]` elements that are not inside an exclusion, in document order. A plain answer
// has one; an answer that used a tool has one per stretch of text between tool rows
// (claude-tool-use.html, claude-tool-use-2.html, 2026-12-13).
//
// No rule here depends on view state (`data-closed`, `data-state`, `aria-expanded`): opening a tool
// row adds its details inside the row, and the row is left out whatever it holds. Otherwise a click
// on "Used a tool" would change the answer's text and re-index it, the same reason the Gemini app's
// code the model ran is decided by structure, never by `display`.

export interface ClaudeExclusion {
  /** Stable label, used in tests and in the popup reason lookup. */
  name: string;
  selector: string;
  /** Why it is left out. */
  reason: string;
  /** The fixture(s) it was read from, comma-separated (each is checked to really contain it). */
  fixture: string;
}

/** An answer's text body. Shared with claude.ts. */
export const PROSE = '[data-cds="Prose"]';

export const CLAUDE_EXCLUSIONS: readonly ClaudeExclusion[] = [
  {
    name: 'tool row',
    selector: '[data-testid="TurnStatus"]',
    reason:
      'a tool step, not the answer: its title ("Searched the web", "Used a tool"), a status line such as "Settling where … should go" (the model\'s working, left out for the same reason as the Gemini app\'s thinking), the hidden live region repeating it, and, once opened, its details',
    fixture: 'claude-tool-use.html, claude-tool-use-2.html',
  },
  {
    name: 'source chip',
    selector: '[data-citations]',
    reason:
      'a source link at the end of a paragraph ("sciencedaily.com +3"), not part of the answer\'s words; read, it would be glued into the sentence. Anchored on data-citations, never data-not-prose, which also wraps code blocks',
    fixture: 'claude-tool-use-2.html',
  },
  {
    name: 'screen-reader heading',
    selector: 'h3[data-find-omitted]',
    reason: 'the hidden "Claude responded: …" summary heading for screen readers; it repeats the start of the answer',
    fixture: 'claude-conversation-2026-12.html, claude-math.html, claude-tool-use.html, claude-tool-use-2.html',
  },
  {
    name: 'action bar',
    selector: '[data-testid="message-actions"]',
    reason: 'the buttons and the time under the answer ("2 minutes ago")',
    fixture: 'claude-conversation-2026-12.html, claude-math.html, claude-tool-use.html, claude-tool-use-2.html',
  },
];

/** Any excluded part, as one selector. */
export const EXCLUDED_SELECTOR = CLAUDE_EXCLUSIONS.map((e) => e.selector).join(', ');

/**
 * The exclusion `node` is inside, the innermost one, looking no higher than `within` (an answer).
 * Null when it is in none, or when `node` is not inside `within`.
 */
export function exclusionAt(node: Node, within: Element): ClaudeExclusion | null {
  if (!within.contains(node)) return null;
  const start = node.nodeType === 1 ? (node as Element) : node.parentElement;
  for (let el = start; el && el !== within.parentElement; el = el.parentElement) {
    const hit = CLAUDE_EXCLUSIONS.find((x) => el!.matches(x.selector));
    if (hit) return hit;
  }
  return null;
}

/**
 * The OUTERMOST excluded element `node` is inside, looking no higher than `within` (an answer), or
 * null. Exclusions nest (a chip's text is in spans inside `[data-citations]`), and moving a
 * selection boundary outside "the" part has to clear all of it.
 */
export function outermostExcludedElementAt(node: Node, within: Element): Element | null {
  if (!within.contains(node)) return null;
  const start = node.nodeType === 1 ? (node as Element) : node.parentElement;
  let found: Element | null = null;
  for (let el = start; el && el !== within.parentElement; el = el.parentElement) {
    if (el.matches(EXCLUDED_SELECTOR)) found = el;
  }
  return found;
}

/** The answer's bodies: its outer Proses that are not inside an exclusion, in document order. */
export function bodiesOf(answer: Element): Element[] {
  return Array.from(answer.querySelectorAll(PROSE)).filter((prose) => {
    const outer = prose.parentElement?.closest(PROSE);
    if (outer && answer.contains(outer)) return false;
    return exclusionAt(prose, answer) === null;
  });
}

/** `el` itself when it holds no excluded part, else a detached copy with them removed. */
export function withoutExcluded<T extends Element>(el: T): T {
  if (!el.querySelector(EXCLUDED_SELECTOR)) return el;
  const clone = el.cloneNode(true) as T;
  clone.querySelectorAll(EXCLUDED_SELECTOR).forEach((x) => x.remove());
  return clone;
}
