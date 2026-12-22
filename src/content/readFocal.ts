// DOM -> RawFocal, through the site adapter (no selectors here). Shared by the real Explain
// click and the __glossPrompt dry run, so both see exactly the same thing.

import { requireAdapter } from '@/sites';
import type { SiteMessage } from '@/sites/types';
import type { RawFocal } from '@/context/types';
import { MAX_RECENT_COUNT } from '@/context/limits';
import { firstNonPositionId } from '@/rag/positionId';

/**
 * Null when the page gave us a message id that is not a position (see rag/positionId.ts): the
 * prompt's message numbers and before/after labels are computed from ids, so a bad one would
 * produce a well-formed prompt with the wrong order in it. Refusing is the safe answer.
 */
export function rawFocalForMessage(message: SiteMessage, highlight: string, paragraph: string): RawFocal | null {
  const lookup = message.role === 'assistant' ? requireAdapter().getUserQuestionFor(message.id) : null;
  const recent = requireAdapter().getRecentMessages(message.id, MAX_RECENT_COUNT);

  const bad = firstNonPositionId([
    message.id,
    ...(lookup?.message ? [lookup.message.id] : []),
    ...recent.messages.map((m) => m.id),
  ]);
  if (bad !== null) {
    console.warn(`[gloss-ai] not explaining: a message id from this page is not a position: ${JSON.stringify(bad)}`);
    return null;
  }

  const orderStatus = requireAdapter().getOrderStatus?.(message.id);
  return {
    highlight,
    paragraph,
    ...(orderStatus ? { orderStatus } : {}),
    source: { id: message.id, role: message.role, text: requireAdapter().getMessageContent(message.element) },
    question: lookup?.message ?? null,
    questionStatus: lookup ? lookup.status : 'not-applicable',
    preceding: recent.messages,
    precedingEndsAtGap: recent.endsAtGap,
  };
}

/**
 * Why a selection could not be explained, in a sentence for the popup, or null when the site has
 * nothing to say (the click then does nothing). The message having
 * been found but refused is the id guard above; anything else is the adapter's to explain.
 */
export function whyNotExplainable(selected: Range): string | null {
  const adapter = requireAdapter();
  const range = adapter.adjustSelection?.(selected) ?? selected; // the same range the click reads (readRawFocal)
  if (adapter.getMessageForNode(range.startContainer)) {
    return 'I found this message, but its position on the page looks wrong, so I did not use it. The console has details.';
  }
  return adapter.explainBlockedReason?.(range.startContainer) ?? null;
}

export function readRawFocal(selected: Range, highlight: string): RawFocal | null {
  return readFocalAtClick(selected, highlight)?.raw ?? null;
}

/**
 * readRawFocal, plus the message it was read from (v12 Task 8: the popup opens beside that answer when
 * its margin has room; Task 10: the popup re-finds its highlight in it by id after a re-render). The
 * same single adapter lookup, so no new selector. `quote` is the highlight as the popup shows it: the
 * selection's text, without what the site's reader leaves out (getSelectionText).
 */
export function readFocalAtClick(
  selected: Range,
  highlight: string,
): { raw: RawFocal; messageElement: HTMLElement; message: SiteMessage; quote: string } | null {
  const adapter = requireAdapter();
  // A boundary at the very edge of a part that is not the answer (a source chip) moves just outside
  // it, so a zero-width overlap is not read as a selection inside that part. Never mutates `selected`.
  const range = adapter.adjustSelection?.(selected) ?? selected;
  const message = adapter.getMessageForNode(range.startContainer);
  if (!message) return null;
  // A selection that is all one formula is sent as that formula's source, not as its glyphs.
  // The highlight is read from the range the user made, NOT the adjusted one: a moved boundary left
  // an invisible part of the excluded element inside the original selection (an icon glyph, hidden
  // text), which the browser's own selection text carries, and the site's cleaning drops it. The
  // adjusted range touches no excluded part, so asking it would return null and keep that text.
  // When no boundary moved, range === selected and this is exactly as before.
  const formula = adapter.getFormulaHighlight?.(selected) ?? null;
  const raw = rawFocalForMessage(message, formula ?? highlight, adapter.getParagraphAround(range));
  return raw ? { raw, messageElement: message.element, message, quote: adapter.getSelectionText?.(selected) ?? highlight } : null;
}

/**
 * The quote a reason popup shows ("I can't read this part of the chat"): the selection's text as the
 * site's reader would read it (a citation pill's text left out), as the Explain popup's quote is.
 * Display only, nothing sent. A throw falls back to the raw text: the reason popup must always open.
 */
export function quoteForReason(selected: Range, text: string): string {
  try {
    return requireAdapter().getSelectionText?.(selected) ?? text;
  } catch {
    return text;
  }
}
