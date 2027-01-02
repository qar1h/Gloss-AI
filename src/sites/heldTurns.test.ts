import { describe, expect, it } from 'vitest';
import { HELD_GAP_PX, cutAtHeldTurns, type Cut } from './heldTurns';

/**
 * Reads a list as the live probe was written down: `*` is a held turn, `|` a large gap (2254 px, the
 * smallest one seen live) before the next turn; every other neighbour is 12 px away (the largest seen).
 */
function cut(list: string, gap = 2254): Cut {
  const held: boolean[] = [];
  const gaps: number[] = [];
  let next = 12;
  for (const token of list.split(' ')) {
    if (token === '|') {
      next = gap;
      continue;
    }
    held.push(token.endsWith('*'));
    gaps.push(next);
    next = 12;
  }
  return cutAtHeldTurns(held, (i) => gaps[i]!);
}

describe('cutAtHeldTurns: the lists seen live', () => {
  it.each([
    ['1 2* 3 4 5 6', [0], 0],
    ['2* | 5 6 7 8', [0, 1], 1],
    ['2* | 6 7 8', [0, 1], 1],
    ['1 | 7*', [0, 1], 0],
    ['2* 3* | 6 7 8', [0, 2], 1],
    ['2 3 4 | 8*', [0, 3], 0],
  ])('%s', (list, starts, main) => {
    expect(cut(list)).toEqual({ starts, main });
  });
});

describe('cutAtHeldTurns: what is not cut', () => {
  it('the last turn held with normal spacing: a click in the newest answer', () => {
    expect(cut('5 6 7 8*')).toEqual({ starts: [0], main: 0 });
  });
  it('a large gap with nothing held', () => {
    expect(cut('2 | 6 7 8')).toEqual({ starts: [0], main: 0 });
  });
  it('a large gap beside a held turn that is not at the edge: an unheld turn lies beyond it', () => {
    expect(cut('1 2* | 6 7 8')).toEqual({ starts: [0], main: 0 });
  });
  it('an empty list and a single turn', () => {
    expect(cutAtHeldTurns([], () => 9999)).toEqual({ starts: [0], main: 0 });
    expect(cut('7*')).toEqual({ starts: [0], main: 0 });
  });
  it('a gap that cannot be measured', () => {
    expect(cutAtHeldTurns([true, false], () => null)).toEqual({ starts: [0], main: 0 });
  });
  it('a gap just under the threshold; at the threshold it is', () => {
    expect(cut('2* | 6 7', HELD_GAP_PX - 1).starts).toEqual([0]);
    expect(cut('2* | 6 7', HELD_GAP_PX).starts).toEqual([0, 1]);
  });
});

describe('cutAtHeldTurns: more than one cut', () => {
  it('a turn held at each end (the selection moved from one to the other)', () => {
    expect(cut('2* | 5 6 | 9*')).toEqual({ starts: [0, 1, 3], main: 1 });
  });
  it('two held turns far apart on the same side', () => {
    expect(cut('2* | 5* | 9 10')).toEqual({ starts: [0, 1, 2], main: 2 });
  });
  it('every mounted turn held: the largest part is the main one', () => {
    expect(cut('2* | 7* 8*')).toEqual({ starts: [0, 1], main: 1 });
    expect(cut('2* 3* | 8*')).toEqual({ starts: [0, 2], main: 0 });
  });
});

describe('cutAtHeldTurns: geometry is read only when a turn is held at an edge', () => {
  it('asks for no gap when neither end is held', () => {
    let asked = 0;
    cutAtHeldTurns([false, true, false], () => (asked++, 9999));
    expect(asked).toBe(0);
  });
});
