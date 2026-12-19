// The highlight the popup follows (v12 Task 10, plan section 4, "Sending a message in the chat").
//
// The popup follows a copy of the click's Range. On the Gemini app that range collapses when the old
// answer is re-rendered (P3 (c): sending a message re-renders it; the text is still on the page), and
// after a site partly re-renders a paragraph a range can describe a different span (Task 8 review M5).
// So at the click a TEXT ANCHOR is saved: the message's id, the highlighted text as the message
// element's text nodes give it (not Range.toString(), which adds MathML and line breaks), and its
// character offset in the concatenation of that element's text nodes. When the range is collapsed,
// disconnected, or no longer holds that text, the message is found again by id among the adapter's
// messages (no selector here) and a new range is built: at the saved offset if the text is there,
// else at the text's ONE occurrence in the message. No match, or more than one, means "off screen":
// never a guess at which one. The new range is kept, so this runs once per re-render, not per frame.
//
// This drives only WHERE THE POPUP SITS, never what is read or sent (CLAUDE.md: a site signal that
// might misfire may only drive a note or the look). A misfire costs a popup in the wrong place.

import type { SiteMessage } from '@/sites/types';
import { selectedText, type SelectionBoundaries } from '@/sites/formulaSelection';
import { readAnchor } from './anchorRects';
import type { PopupAnchor } from './placement';

export interface TextAnchor {
  /** The message's id at the click (SiteMessage.id). */
  messageId: string;
  /** The highlighted text inside the message, from its text nodes. Empty: nothing to re-find. */
  text: string;
  /** Where that text starts in the concatenation of the message element's text nodes. */
  offset: number;
}

/** The parts of a Range read here (a browser Range has them all). */
export type RangeBoundaries = SelectionBoundaries & { collapsed: boolean };

function textNodesOf(root: Node): Text[] {
  const doc = root.ownerDocument;
  if (!doc) return [];
  const out: Text[] = [];
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n as Text);
  return out;
}

/** The range's selected text nodes that lie inside `element`, with the part of each that is selected. */
function selectedInside(range: SelectionBoundaries, element: Node): { node: Text; text: string; from: number }[] {
  return selectedText(range)
    .filter(({ node }) => element.contains(node))
    .map(({ node, text }) => ({ node, text, from: node === range.startContainer ? range.startOffset : 0 }));
}

/** The range's text inside `element`, as its text nodes give it. */
export function rangeText(range: SelectionBoundaries, element: Node): string {
  return selectedInside(range, element)
    .map((part) => part.text)
    .join('');
}

/** The text anchor of `range` in `message`: its text from the text nodes and its offset there. */
export function saveTextAnchor(range: SelectionBoundaries, message: SiteMessage): TextAnchor {
  const parts = selectedInside(range, message.element);
  const first = parts[0];
  if (!first) return { messageId: message.id, text: '', offset: 0 };
  let offset = 0;
  for (const node of textNodesOf(message.element)) {
    if (node === first.node) break;
    offset += node.data.length;
  }
  return { messageId: message.id, text: parts.map((part) => part.text).join(''), offset: offset + first.from };
}

/** The text node and the offset in it for a character position (`end`: a position that ends a span). */
function pointAt(nodes: Text[], position: number, end: boolean): { node: Text; offset: number } | null {
  let start = 0;
  for (const node of nodes) {
    const length = node.data.length;
    if (end ? position > start && position <= start + length : position >= start && position < start + length) {
      return { node, offset: position - start };
    }
    start += length;
  }
  return null;
}

/**
 * A new range for `anchor` in its message as the page has it now, or null (counts as off screen): the
 * message is gone, the text is not there, or it is there more than once and not at the saved offset.
 */
export function reanchor(anchor: TextAnchor, messages: SiteMessage[]): Range | null {
  if (!anchor.text) return null;
  const message = messages.find((m) => m.id === anchor.messageId);
  if (!message) return null;
  const nodes = textNodesOf(message.element);
  const full = nodes.map((node) => node.data).join('');
  let at = anchor.offset;
  if (full.slice(at, at + anchor.text.length) !== anchor.text) {
    at = full.indexOf(anchor.text);
    if (at < 0 || full.indexOf(anchor.text, at + 1) >= 0) return null; // none, or more than one
  }
  const start = pointAt(nodes, at, false);
  const end = pointAt(nodes, at + anchor.text.length, true);
  const doc = message.element.ownerDocument;
  if (!start || !end || !doc) return null;
  const range = doc.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  return range;
}

/** The range still describes the highlight: not collapsed, on the page, and holding the saved text (M5). */
function stillHolds(range: RangeBoundaries, element: Node, text: string): boolean {
  if (range.collapsed || !range.startContainer.isConnected || !range.endContainer.isConnected) return false;
  return rangeText(range, element) === text;
}

/**
 * How the popup reads its anchor again (on a scroll, a resize or a zoom): the kept range, re-anchored
 * once by its text when it no longer holds the highlight, then its rects (anchorRects.ts). Null: the
 * highlight can't be placed (off screen). Without a message (a selection no message holds), the range
 * alone, as before.
 */
export function anchorReader(range: Range, message: SiteMessage | null, messages: () => SiteMessage[]): () => PopupAnchor | null {
  const saved = message ? saveTextAnchor(range, message) : null;
  let current = range;
  let element: HTMLElement | null = message?.element ?? null;
  return () => {
    if (saved?.text && element && !stillHolds(current, element, saved.text)) {
      let all: SiteMessage[];
      try {
        all = messages();
      } catch (error) {
        console.warn('[gloss-ai] could not read the messages to find the highlight again:', error);
        return null;
      }
      const again = reanchor(saved, all);
      if (!again) return null;
      current = again;
      element = all.find((m) => m.id === saved.messageId)?.element ?? element;
    }
    return readAnchor(current, element);
  };
}
