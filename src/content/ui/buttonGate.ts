// When the Explain button may show (v12 Batch A fix, item 2). Seen live on ChatGPT: after a click on
// Explain with the words still selected, the button came back while the popup was open. Two paths
// show the button (index.ts), and both now ask this gate:
//
// - the re-show rule (Task 5: a mouseup, keyup or dragend with text still selected, selection.ts):
//   never while an Explain is in progress (from the click until its popup is open), and, while a popup
//   is open, never for the very words it explains. DIFFERENT words with a popup open do get the button
//   back (batch B step 0, item 1: V12-X2c shows it on selection, so after Escape a press-drag inside
//   those words must bring it back too; it used to want "no popup open" and did not);
// - a selectionchange: never while an Explain is in progress, and, while the popup is open, never for
//   the very selection being explained. A page that re-applies its own selection after a click (which
//   is what a selectionchange with the same words most likely is; the live cause is not confirmed)
//   fires one, and the button would show under the popup. A DIFFERENT selection still shows it, so
//   something else can be explained while a sticky popup stays open (v10).
//
// "The same selection" is the same boundary points, or (in case the page put back an equal range
// whose boundaries are expressed differently) the same text at the same place on screen. Once the popup
// is closed the gate says nothing about the explained words, so after Escape a press-drag inside them
// brings the button back (V12-V13). Pure apart from the `popupOpen` it is given.

import type { SelectionInfo } from './selection';

interface Explained {
  startContainer: Node;
  startOffset: number;
  endContainer: Node;
  endOffset: number;
  text: string;
  rect: { top: number; left: number; width: number; height: number };
}

export interface ButtonGate {
  /** An Explain click starts, for `info` (the selection it explains). */
  beginExplain(info: SelectionInfo): void;
  /** The click's own part is over (its popup is open, or nothing opened). */
  endExplain(): void;
  /** The re-show rule (mouseup / keyup / dragend) may show the button for `info` (null: no selection) now. */
  mayReshow(info: SelectionInfo | null): boolean;
  /** A selectionchange reporting `info` may show the button now. */
  mayShowOnChange(info: SelectionInfo): boolean;
}

/** Within a pixel: the same place on screen. */
const SAME_PLACE_PX = 1;

function snapshot(info: SelectionInfo): Explained {
  const { range, rect } = info;
  return {
    startContainer: range.startContainer,
    startOffset: range.startOffset,
    endContainer: range.endContainer,
    endOffset: range.endOffset,
    text: info.text,
    rect: { top: rect.top, left: rect.left, width: rect.width, height: rect.height },
  };
}

function sameSelection(explained: Explained, info: SelectionInfo): boolean {
  const { range, rect } = info;
  const sameBoundaries =
    range.startContainer === explained.startContainer &&
    range.startOffset === explained.startOffset &&
    range.endContainer === explained.endContainer &&
    range.endOffset === explained.endOffset;
  if (sameBoundaries) return true;
  const near = (a: number, b: number) => Math.abs(a - b) <= SAME_PLACE_PX;
  return (
    info.text === explained.text &&
    near(rect.top, explained.rect.top) &&
    near(rect.left, explained.rect.left) &&
    near(rect.width, explained.rect.width) &&
    near(rect.height, explained.rect.height)
  );
}

export function createButtonGate(popupOpen: () => boolean): ButtonGate {
  let explaining = false;
  let explained: Explained | null = null;
  return {
    beginExplain(info) {
      explaining = true;
      explained = snapshot(info);
    },
    endExplain() {
      explaining = false;
    },
    mayReshow(info) {
      if (explaining) return false;
      if (!popupOpen()) return true;
      // A popup is open: nothing selected has nothing to show; the words it explains never come back.
      return info !== null && !(explained !== null && sameSelection(explained, info));
    },
    mayShowOnChange(info) {
      if (explaining) return false;
      return !(popupOpen() && explained !== null && sameSelection(explained, info));
    },
  };
}
