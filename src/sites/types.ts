// The contract every per-site adapter implements. All DOM/selector knowledge for a
// given chat site lives behind this interface (see src/sites/claude.ts) — nothing
// outside src/sites/ should know what a site's HTML looks like.

import type { Block } from '@/rag/types';
import type { OrderStatus } from '../context/types';

export interface SiteMessage {
  /**
   * The message's POSITION in the chat as a decimal integer string ("0", "1", ...) — NOT a site
   * uuid. Chunk ordering, the before/after labels in the prompt and coverage all do Number(id),
   * and Number('3af60251-...') is NaN: the prompt would still be well-formed, with the chat in
   * the wrong order and nothing logged. The indexer refuses ids that fail positionFromId
   * (src/rag/positionId.ts). A site whose DOM has only uuids must derive a position.
   */
  id: string;
  role: 'user' | 'assistant';
  element: HTMLElement;
}

/** A message read from the page: its id follows the same position contract as SiteMessage.id; its text is getMessageContent-style. */
export interface SiteTextMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
}

/** The result of looking for the user message that produced an assistant message. */
export interface QuestionLookup {
  message: SiteTextMessage | null;
  /** Why `message` is null: 'not-loaded' = the page has a gap right before it; 'none' = the chat starts there. */
  status: 'found' | 'not-loaded' | 'none';
}

/** The result of reading the messages just before a message. */
export interface RecentLookup {
  /** Contiguous with the message (no gap), chat order, oldest first. */
  messages: SiteTextMessage[];
  /** Fewer than asked for were found because the page has a gap, not because the chat starts there. */
  endsAtGap: boolean;
}

export interface SiteAdapter {
  /** Find the chat message that contains the given DOM node, if any. */
  getMessageForNode(node: Node): SiteMessage | null;

  /**
   * Extract the plain text of a message element, flattened to one line. Used as a cheap
   * change-detection key by the indexer; NOT for the prompt (it destroys code formatting).
   */
  getMessageText(el: HTMLElement): string;

  /**
   * A message's text for the prompt: built from the same blocks the chunker indexes, rendered
   * by the same function, so code keeps its newlines and indentation.
   */
  getMessageContent(el: HTMLElement): string;

  /** Extract the paragraph of text surrounding a selection range. */
  getParagraphAround(range: Range): string;

  /**
   * Find the user message that produced the given assistant message. Only rows contiguous with
   * it count: across a gap in the mounted rows (virtualization) the nearest mounted user
   * message is NOT its question, so the result says 'not-loaded' instead of guessing.
   */
  getUserQuestionFor(assistantMessageId: string): QuestionLookup;

  /**
   * Get up to `count` messages immediately before the given message id, in chat order, stopping
   * at the first gap in the mounted rows.
   */
  getRecentMessages(beforeId: string, count: number): RecentLookup;

  /** Watch a message element for streaming updates. Returns an unsubscribe function. */
  watchForStreamingUpdate(el: HTMLElement, onUpdate: () => void): () => void;

  /** The current conversation's stable id (from the URL), or null if not on a chat page. */
  getConversationId(): string | null;

  /** The element that contains the whole message list: the right target to watch for new/removed messages. */
  getTranscriptRoot(): HTMLElement | null;

  /** Attribute names whose change should trigger an index pass (for example a streaming flag). */
  readonly observedAttributes: string[];

  /** Every message currently rendered in the DOM, in chat order. */
  getAllMessages(): SiteMessage[];

  /** Whether a message is still being written (mid-stream). */
  isStreaming(el: HTMLElement): boolean;

  /** The position of the conversation's true last message, if that row is currently rendered. */
  getLastMessagePosition(): number | null;

  /**
   * How many messages the whole chat has, or null when the page doesn't say. Not derivable from
   * getLastMessagePosition: positions count from 0 only where the site numbers messages (claude.ai);
   * elsewhere they start at an arbitrary base (10000 on the Gemini app and ChatGPT). Feeds the
   * coverage line ("N of ~M messages indexed") in the console and the popup.
   */
  getChatLength(): number | null;

  /** A message's content broken into ordered, typed blocks (paragraphs, headings, code, ...). */
  getMessageBlocks(el: HTMLElement): Block[];

  /**
   * Only for sites that may hand a DOM element to a different message as the user scrolls (a
   * virtualized list that recycles rows). Says whether `message.element` still is that message.
   * The indexer asks before it reads the element and again before it writes what it read, so one
   * turn's text is never stored under another turn's id. Omit it and the element is trusted.
   */
  isMessageCurrent?(message: SiteMessage): boolean;

  /**
   * Only for sites whose message positions are valid for part of a page's life (ChatGPT). A string
   * naming the numbering the current ids belong to; it changes whenever stored positions stop
   * being valid. The stored index is wiped when it differs from the one it was written under
   * (src/rag/generationGate.ts). Omit it (Claude) and the index is kept across reloads.
   */
  getIndexGeneration?(): string | null;

  /**
   * Only for sites whose index rows belong to one page load (ChatGPT, the Gemini app): this load's
   * token, the part after `~` in getConversationId(). The page-load lock (src/rag/pageLoadLock.ts)
   * is taken under it as soon as the indexer starts, so other tabs see this load as open from the
   * start, before it has a chat id or has written anything.
   */
  readonly pageLoadToken?: string;

  /**
   * Optional. Fixed text the site's reader writes in place of something it could not read (ChatGPT: a
   * code gap marker, the partial-code placeholder). It can reach a highlight or a paragraph, and is left
   * out of the search query built from them (never out of the prompt): it is not words the user selected.
   */
  readonly readerMarkers?: readonly string[];

  /**
   * Only for sites whose message order is partly unknown. Says whether the index may be searched
   * for this message, and what the popup should tell the user. Omit it and the order is trusted.
   */
  getOrderStatus?(messageId: string): OrderStatus;

  /**
   * Optional. Called when a selection is NOT inside a message the adapter can read. Returns one plain
   * sentence saying why (a message still being written, a layout it does not recognise, a part of
   * the page that is not a message), which the popup shows. A click must never end in silence. Omit
   * it and the click does nothing, as before. Must contain no chat text (it may be logged).
   */
  explainBlockedReason?(node: Node): string | null;

  /**
   * Optional. When all of a selection's text lies inside ONE formula (a selection inside it, or one
   * that covers it exactly), that formula's source, written exactly as this site's reader writes it
   * in the message text (`$…$` or `$$…$$`), so it is also found in the paragraph. Null otherwise; the
   * selection's own text is then the highlight. Omit it and the selection's text is always used. A
   * browser's selection text of a rendered formula is its glyphs in layout order, which reads as
   * nonsense ("x= 2a −b± b 2 −4ac").
   *
   * It may also clean site chrome out of the highlight text: when a selection covers message words
   * and a part the site's reader leaves out (claude.ai: a source chip or a tool row), the selection's
   * text without that part. And it may give back the whitespace a browser's selection text gets wrong
   * (the Gemini app: the line breaks and indentation of a question's lines). Null when there is nothing
   * to replace.
   */
  getFormulaHighlight?(range: Range): string | null;

  /**
   * Optional. The selection's text as the popup quotes it (and as `__glossHybrid()` searches for it),
   * without the parts the site's reader leaves out, or null when it covers none: the page's own text is
   * then quoted, formulas as they are drawn. When it covers one, this is the same cleaned text as
   * getFormulaHighlight's, written as the reader writes it, so a fully selected formula in it is its
   * source (`$…$`), as in claude.ai's cleaning. Omit it and the browser's selection text is quoted as
   * it is.
   */
  getSelectionText?(range: Range): string | null;

  /**
   * Optional. Called once on the selection's range before anything else reads it (the message, the
   * reason, the paragraph, the highlight). For a site with named parts that are not the answer
   * (claude.ai: source chips, tool rows): a boundary that sits at the very edge of such a part, so
   * that ZERO of its characters are selected, is moved just outside it. A drag that starts in the
   * blank space after a source chip lands its start inside the chip, at its end, and would be
   * refused as "a source link" although only answer text is selected.
   *
   * On the Gemini app a boundary INSIDE a source chip is moved too, over the chip's own characters: a
   * chip sits in a sentence and its name is never read, so the highlight is the words around it. And a
   * selection that covers nothing but such parts is moved inside the first one, so that it gets that
   * part's reason.
   *
   * It must never change which characters of the MESSAGE are selected: it only moves a boundary across
   * a part that is not read. Never mutates the range it is given (that may be the page's
   * live selection): it returns that same range when nothing moves, else an adjusted clone. Omit it
   * and the range is used as it is.
   */
  adjustSelection?(range: Range): Range;

  /**
   * Optional (v12 Task 12). The screen rects of the site's own chip that shows on a selection
   * (claude.ai's "Reply", ChatGPT's "Ask ChatGPT", the Gemini app's "Ask Gemini"), as the page shows
   * them now; a rect with no size is left out, and none is an empty list. It may ONLY move our Explain
   * button out of the chip's way: nothing read, sent, stored or noted ever depends on it, so a selector
   * that stops matching only puts the button back at its usual spot. Omit it and nothing is avoided.
   */
  getSelectionChipRects?(): DOMRect[];

  /**
   * Optional (round P, live re-test). For a site whose chip arrives LATE (ChatGPT's "Ask ChatGPT" shows
   * 1-2 s after the selection, and can sit above it or below it): the areas the chip may take, from the
   * selection's first and last line rects alone (screen px). Giving it also asks for the selection's own
   * row first (beside the end of the last line), where no chip can arrive, so the button never has to move
   * when the chip does. Like getSelectionChipRects it may ONLY move our Explain button. Omit it, as claude.ai
   * and the Gemini app do (their chips show at once, and are read as they are), and nothing changes.
   */
  predictSelectionChipRects?(selection: {
    firstLine: { left: number; top: number; right: number; bottom: number };
    lastLine: { left: number; top: number; right: number; bottom: number };
  }): { left: number; top: number; right: number; bottom: number }[];

  /** Debug only: ids (or a placeholder) of DOM rows getAllMessages() couldn't recognize
   * (missing role or id) — lets the indexer log what it's silently not indexing. */
  getUnrecognizedRowIds(): string[];
}
