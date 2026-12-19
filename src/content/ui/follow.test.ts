// v12 Task 10 (plan section 4; D3 A, with the spec's "moved stays put"): what a scroll does to the
// popup, one test per cell of the section's table. Pure: the anchor read now, the window, the popup's
// state in; an action out.

import { describe, expect, it } from 'vitest';
import { followAnchor, type FollowState } from './follow';
import { placePopup, type PopupAnchor, type Rect } from './placement';

const VIEWPORT = { width: 1200, height: 800 };
const CHROME = { header: 44, footer: 51 };
const box = (top: number, bottom: number, left = 50): Rect => ({ top, bottom, left, right: left + 40 });
const anchor = (top: number, bottom: number, message: Rect | null = null): PopupAnchor => ({
  rect: box(top, bottom),
  lastLine: box(top, bottom),
  message,
});

const FRESH: FollowState = { kept: false, moved: false, sheet: false, side: 'below' };
const KEPT: FollowState = { ...FRESH, kept: true };
const MOVED: FollowState = { ...FRESH, moved: true };
const MOVED_KEPT: FollowState = { ...FRESH, moved: true, kept: true };
const SHEET: FollowState = { ...FRESH, sheet: true, side: null };

const ON = anchor(300, 320);
const OFF_TOP = anchor(-60, -40);
const OFF_BOTTOM = anchor(820, 840);

const follow = (a: PopupAnchor | null, state: FollowState) => followAnchor(a, VIEWPORT, state, CHROME);

describe('followAnchor: section 4\'s table', () => {
  it('fresh, highlight on screen: follows (placed by it)', () => {
    expect(follow(ON, FRESH)).toEqual({ kind: 'place', placement: placePopup(ON, VIEWPORT, CHROME) });
  });

  it('fresh, highlight off screen: closes (off either edge)', () => {
    expect(follow(OFF_TOP, FRESH)).toEqual({ kind: 'close' });
    expect(follow(OFF_BOTTOM, FRESH)).toEqual({ kind: 'close' });
  });

  it('kept, highlight on screen: follows', () => {
    expect(follow(ON, KEPT)).toEqual({ kind: 'place', placement: placePopup(ON, VIEWPORT, CHROME) });
  });

  it('kept, highlight off screen: docks to the edge it went off', () => {
    expect(follow(OFF_TOP, KEPT)).toEqual({ kind: 'dock', edge: 'top' });
    expect(follow(OFF_BOTTOM, KEPT)).toEqual({ kind: 'dock', edge: 'bottom' });
  });

  it('moved, highlight on screen: stays put', () => {
    expect(follow(ON, MOVED)).toEqual({ kind: 'stay' });
  });

  it('moved, highlight off screen: stays put (never closes, never docks)', () => {
    expect(follow(OFF_TOP, MOVED)).toEqual({ kind: 'stay' });
    expect(follow(OFF_BOTTOM, MOVED)).toEqual({ kind: 'stay' });
    expect(follow(null, MOVED)).toEqual({ kind: 'stay' });
  });

  it('sheet, highlight on screen: stays docked', () => {
    expect(follow(ON, SHEET)).toEqual({ kind: 'stay' });
  });

  it('sheet, highlight off screen: stays docked (a fresh sheet does not close)', () => {
    expect(follow(OFF_TOP, SHEET)).toEqual({ kind: 'stay' });
    expect(follow(OFF_BOTTOM, SHEET)).toEqual({ kind: 'stay' });
    expect(follow(null, SHEET)).toEqual({ kind: 'stay' });
  });
});

describe('followAnchor: edges and the cases the table implies', () => {
  it('a collapsed or zero rect counts as off screen, never as a jump to (0, 0)', () => {
    const zero = { rect: box(0, 0, 0), lastLine: box(0, 0, 0), message: null };
    zero.rect.right = 0;
    zero.lastLine.right = 0;
    expect(follow(zero, FRESH)).toEqual({ kind: 'close' });
    expect(follow(null, FRESH)).toEqual({ kind: 'close' });
  });

  it('M2 (controller ruling): a kept popup whose highlight can\'t be found docks: to the edge it was last seen going off, else the nearer edge', () => {
    const zero = { rect: box(0, 0, 0), lastLine: box(0, 0, 0), message: null };
    zero.rect.right = 0;
    zero.lastLine.right = 0;
    const kept = (lastKnown: Rect | null): FollowState => ({ ...KEPT, lastKnown });
    expect(follow(null, kept(box(-60, -40)))).toEqual({ kind: 'dock', edge: 'top' });
    expect(follow(null, kept(box(820, 840)))).toEqual({ kind: 'dock', edge: 'bottom' });
    // Last seen on screen: the edge nearer to where it was.
    expect(follow(zero, kept(box(100, 120)))).toEqual({ kind: 'dock', edge: 'top' });
    expect(follow(null, kept(box(600, 620)))).toEqual({ kind: 'dock', edge: 'bottom' });
    // Nothing ever seen (not reachable from the popup, which always has the click's anchor): the top.
    expect(follow(null, kept(null))).toEqual({ kind: 'dock', edge: 'top' });
    expect(follow(null, KEPT)).toEqual({ kind: 'dock', edge: 'top' });
    // Moved still stays put; fresh still closes.
    expect(follow(null, { ...MOVED_KEPT, lastKnown: box(820, 840) })).toEqual({ kind: 'stay' });
    expect(follow(null, { ...FRESH, lastKnown: box(100, 120) })).toEqual({ kind: 'close' });
  });

  it('a kept or moved popup is never closed by a scroll (Review Focus 1)', () => {
    const anchors = [ON, OFF_TOP, OFF_BOTTOM, anchor(-5000, -4980), anchor(5000, 5020), null];
    for (const state of [KEPT, MOVED, MOVED_KEPT, { ...KEPT, side: 'above' as const }, { ...KEPT, side: 'side' as const }]) {
      for (const a of anchors) expect(follow(a, state).kind).not.toBe('close');
    }
  });

  it('partly on screen is on screen: a highlight cut by the top or bottom edge still follows', () => {
    expect(follow(anchor(-10, 10), FRESH).kind).toBe('place');
    expect(follow(anchor(790, 810), FRESH).kind).toBe('place');
    // Touching the edge from outside is off.
    expect(follow(anchor(-20, 0), FRESH).kind).toBe('close');
    expect(follow(anchor(800, 820), FRESH).kind).toBe('close');
  });

  it('keeps its side: a popup above its highlight stays above while above has room (D1 would put it below)', () => {
    const a = anchor(400, 420);
    expect(placePopup(a, VIEWPORT, CHROME).mode).toBe('below');
    const action = follow(a, { ...FRESH, side: 'above' });
    expect(action.kind).toBe('place');
    if (action.kind !== 'place') return;
    expect(action.placement.mode).toBe('above');
    expect(action.placement.bottom).toBe(800 - (400 - 6));
  });

  it('a side that no longer has room gives way to the D1 rules', () => {
    // Above has 60 - 6 - 8 = 46 px: under the minimum (44 + 51 + 80).
    const action = follow(anchor(60, 80), { ...FRESH, side: 'above' });
    expect(action.kind === 'place' && action.placement.mode).toBe('below');
  });

  it('beside the answer: follows the highlight vertically, still beside it', () => {
    const message = { top: -2000, bottom: 3000, left: 300, right: 700 };
    const action = follow(anchor(150, 170, message), { ...FRESH, side: 'side' });
    expect(action).toEqual({ kind: 'place', placement: placePopup(anchor(150, 170, message), VIEWPORT, CHROME) });
    expect(action.kind === 'place' && action.placement.mode).toBe('side');
  });

  it('with no side to keep (a resize or zoom), the D1 rules choose', () => {
    const a = anchor(400, 420);
    expect(follow(a, { ...FRESH, side: null })).toEqual({ kind: 'place', placement: placePopup(a, VIEWPORT, CHROME) });
  });

  it('the remembered size is used when it follows', () => {
    const size = { width: 360, height: 300 };
    const action = followAnchor(ON, VIEWPORT, KEPT, CHROME, size);
    expect(action).toEqual({ kind: 'place', placement: placePopup(ON, VIEWPORT, CHROME, size) });
    expect(action.kind === 'place' && action.placement.width).toBe(360);
  });
});
