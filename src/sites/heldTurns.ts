// Where a list of mounted ChatGPT turns is NOT consecutive. Pure (no DOM), so it is unit-tested.
//
// ChatGPT normally mounts only consecutive turns, and TurnSequence numbers them on that basis. One thing
// breaks it (probed live 2026-12-30): a turn stays mounted while a selection or a caret is in it, however
// far the user scrolls, so the list can be "turn 2, then turns 6 7 8". Nothing on the page marks the gap.
//
// The rule: there is a cut between two neighbours when the vertical gap between them is large AND every
// turn from there to one end of the list is held. Both are needed:
//  - held alone is not enough: a click in the newest answer holds the last turn, which really does follow
//    the one above it;
//  - a gap alone is not trusted: distance may only confirm what a held turn already suggests. It never
//    decides a turn's number.

/**
 * How far apart two neighbours must be, in CSS pixels, for turns to be missing between them.
 *
 * The gap at a cut is the height of the missing turns, so the smallest one possible is a single turn with
 * a one-line question and a one-line answer. That was not measured; it is estimated at 70 px or more.
 * Consecutive turns were 2 to 12 px apart in the live probe. 48 is four times that spacing and still well
 * under a one-line turn. (The gaps seen live, 2254 to 5620 px, would suggest a larger number, but they
 * were several long turns; a single short one can be all that is missing.) Too low costs a part that is
 * called "not connected" although it is; too high brings back the false conflict.
 */
export const HELD_GAP_PX = 48;

export interface Cut {
  /** The index each part starts at, in order; always begins with 0. One entry: the list is not cut. */
  starts: number[];
  /** Which part is the one on screen: the only part that can hold a turn that is not held. */
  main: number;
}

/**
 * Cuts a list of turns. `held[i]` says whether turn i is held; `gapAbove(i)` is the distance in pixels
 * between turn i - 1 and turn i, or null when it cannot be measured (then there is no cut). It is asked
 * only beside a run of held turns at an edge, because measuring makes the browser lay the page out.
 */
export function cutAtHeldTurns(held: readonly boolean[], gapAbove: (i: number) => number | null): Cut {
  const firstLoose = held.indexOf(false);
  const lastLoose = held.lastIndexOf(false);
  const starts = [0];
  for (let i = 1; i < held.length; i++) {
    const heldToAnEdge = firstLoose === -1 || i <= firstLoose || i > lastLoose;
    if (!heldToAnEdge) continue;
    const gap = gapAbove(i);
    if (gap !== null && gap >= HELD_GAP_PX) starts.push(i);
  }

  const partOf = (i: number) => starts.filter((s) => s <= i).length - 1;
  if (firstLoose !== -1) return { starts, main: partOf(firstLoose) };
  // Every mounted turn is held, so nothing says which part is on screen: the largest (the first of equals).
  const size = (p: number) => (starts[p + 1] ?? held.length) - starts[p]!;
  let main = 0;
  for (let p = 1; p < starts.length; p++) if (size(p) > size(main)) main = p;
  return { starts, main };
}
