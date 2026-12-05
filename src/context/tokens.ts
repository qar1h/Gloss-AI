// Token estimation and trimming. CLAUDE.md's rule is characters / 4: close for English
// prose, an undercount for code (more tokens per character) and a bigger one for
// non-Latin scripts. At a 6000 budget that only shifts real usage, it never breaks a limit;
// every number printed from it is labelled "est.". Pure — no DOM.

export const CHARS_PER_TOKEN = 4;
export const TRIM_MARKER = '[… trimmed …]';

export function estimateTokens(text: string): number {
  return Math.ceil(text.length / CHARS_PER_TOKEN);
}

export interface Trimmed {
  text: string;
  trimmed: boolean;
}

/** Keeps the start and the end of `text` and drops the middle, so the result fits `maxTokens`. */
export function trimMiddle(text: string, maxTokens: number): Trimmed {
  if (estimateTokens(text) <= maxTokens) return { text, trimmed: false };
  const keep = Math.max(0, maxTokens * CHARS_PER_TOKEN - TRIM_MARKER.length - 2);
  const head = Math.ceil(keep / 2);
  const tail = Math.floor(keep / 2);
  const tailText = tail > 0 ? text.slice(text.length - tail) : '';
  return { text: `${text.slice(0, head)}\n${TRIM_MARKER}\n${tailText}`, trimmed: true };
}

/**
 * Keeps a window of `text` centred on `anchor` (e.g. the highlighted paragraph inside a very
 * long message), with a marker on each side that was cut. If the anchor isn't in the text,
 * falls back to trimMiddle.
 */
export function windowAround(text: string, anchor: string, maxTokens: number): Trimmed {
  if (estimateTokens(text) <= maxTokens) return { text, trimmed: false };
  const found = anchor ? text.indexOf(anchor) : -1;
  if (found === -1) return trimMiddle(text, maxTokens);
  return windowAtSpan(text, found, anchor.length, maxTokens);
}

/** How far a cut end may move to land on a line break instead of mid-line. */
const LINE_SNAP_CHARS = 200;

/**
 * Keeps a window of `text` centred on the span [spanStart, spanStart + spanLength), with a marker on
 * each side that was cut. A cut end moves inward to the nearest line break when one is close (code
 * then never starts or ends half-way through a line); it never moves into the span.
 */
export function windowAtSpan(text: string, spanStart: number, spanLength: number, maxTokens: number): Trimmed {
  if (estimateTokens(text) <= maxTokens) return { text, trimmed: false };
  const budget = Math.max(0, maxTokens * CHARS_PER_TOKEN - 2 * (TRIM_MARKER.length + 1));
  const center = spanStart + Math.floor(spanLength / 2);
  let start = Math.max(0, Math.min(center - Math.floor(budget / 2), text.length - budget));
  let end = Math.min(text.length, start + budget);

  if (start > 0 && text[start - 1] !== '\n') {
    const lineEnd = text.indexOf('\n', start);
    if (lineEnd !== -1 && lineEnd < spanStart && lineEnd - start <= LINE_SNAP_CHARS) start = lineEnd + 1;
  }
  if (end < text.length && text[end] !== '\n') {
    const lineStart = text.lastIndexOf('\n', end - 1);
    if (lineStart >= spanStart + spanLength && end - lineStart <= LINE_SNAP_CHARS) end = lineStart;
  }

  const body = text.slice(start, end);
  const lead = start > 0 ? `${TRIM_MARKER}\n` : '';
  const trail = end < text.length ? `\n${TRIM_MARKER}` : '';
  return { text: `${lead}${body}${trail}`, trimmed: true };
}
