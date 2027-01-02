import { describe, expect, it } from 'vitest';
import { BASE_SLOT, LOCAL_BASE, TurnSequence, isLocalPosition, positionOf } from './turnSequence';

const t = (...names: string[]) => names;

describe('positionOf', () => {
  it('gives a user message the even position and an assistant the odd one of its turn', () => {
    expect(positionOf(5000, 'user')).toBe(10000);
    expect(positionOf(5000, 'assistant')).toBe(10001);
    expect(positionOf(5001, 'user')).toBe(10002);
  });
  it('is a valid positional id (decimal digits only, at most 9 of them) across the whole frame', () => {
    expect(String(positionOf(LOCAL_BASE + 50, 'assistant'))).toMatch(/^\d{1,9}$/);
  });
  it('tells window-local positions from frame positions', () => {
    expect(isLocalPosition(positionOf(BASE_SLOT, 'user'))).toBe(false);
    expect(isLocalPosition(positionOf(LOCAL_BASE, 'user'))).toBe(true);
    expect(isLocalPosition(positionOf(LOCAL_BASE + 3, 'assistant'))).toBe(true);
  });
});

describe('TurnSequence: the first window becomes the base', () => {
  it('numbers it from BASE_SLOT in DOM order', () => {
    const seq = new TurnSequence();
    const r = seq.observe(t('a', 'b', 'c'));
    expect(r).toEqual({ slots: [BASE_SLOT, BASE_SLOT + 1, BASE_SLOT + 2], detached: false, reset: false, conflict: null });
    expect(seq.slotOf('b')).toBe(BASE_SLOT + 1);
  });

  it('does nothing for an empty window', () => {
    const seq = new TurnSequence();
    expect(seq.observe([])).toEqual({ slots: [], detached: false, reset: false, conflict: null });
    expect(seq.slotOf('a')).toBeNull();
  });

  it('is idempotent', () => {
    const seq = new TurnSequence();
    seq.observe(t('a', 'b', 'c'));
    const again = seq.observe(t('a', 'b', 'c'));
    expect(again.slots).toEqual([BASE_SLOT, BASE_SLOT + 1, BASE_SLOT + 2]);
    expect(seq.generation).toBe(0);
  });
});

describe('TurnSequence: a window that slides', () => {
  it('keeps known slots and extends downwards', () => {
    const seq = new TurnSequence();
    seq.observe(t('a', 'b', 'c'));
    const r = seq.observe(t('b', 'c', 'd', 'e'));
    expect(r.slots).toEqual([BASE_SLOT + 1, BASE_SLOT + 2, BASE_SLOT + 3, BASE_SLOT + 4]);
    expect(r.detached).toBe(false);
    expect(seq.slotOf('a')).toBe(BASE_SLOT);
  });

  it('extends upwards with lower slots', () => {
    const seq = new TurnSequence();
    seq.observe(t('c', 'd'));
    const r = seq.observe(t('a', 'b', 'c'));
    expect(r.slots).toEqual([BASE_SLOT - 2, BASE_SLOT - 1, BASE_SLOT]);
    expect(seq.slotOf('d')).toBe(BASE_SLOT + 1);
  });

  it('follows a long slow sweep without ever renumbering', () => {
    const seq = new TurnSequence();
    const ids = Array.from({ length: 27 }, (_, i) => `t${i}`);
    for (let s = 0; s + 5 <= ids.length; s++) seq.observe(ids.slice(s, s + 5));
    ids.forEach((id, i) => expect(seq.slotOf(id)).toBe(BASE_SLOT + i));
    expect(seq.generation).toBe(0);
    expect(seq.conflictCount).toBe(0);
  });
});

describe('TurnSequence: a window with no known turn (a jump) is detached', () => {
  it('gets window-local slots and stores nothing', () => {
    const seq = new TurnSequence();
    seq.observe(t('a', 'b', 'c'));
    const r = seq.observe(t('x', 'y'));
    expect(r).toEqual({ slots: [LOCAL_BASE, LOCAL_BASE + 1], detached: true, reset: false, conflict: null });
    expect(seq.slotOf('x')).toBeNull();
    expect(seq.slotOf('a')).toBe(BASE_SLOT);
  });

  it('is not a conflict, and does not touch the generation', () => {
    const seq = new TurnSequence();
    seq.observe(t('a', 'b'));
    seq.observe(t('x', 'y'));
    expect(seq.generation).toBe(0);
    expect(seq.conflictCount).toBe(0);
  });

  it('connects once a window overlaps the known frame, and numbers the new turns from it', () => {
    const seq = new TurnSequence();
    seq.observe(t('e', 'f', 'g')); // the base, at the "bottom"
    expect(seq.observe(t('a', 'b', 'c')).detached).toBe(true); // jumped to the top
    expect(seq.observe(t('b', 'c', 'd')).detached).toBe(true); // slid, still not connected
    const r = seq.observe(t('c', 'd', 'e')); // now it touches the base
    expect(r.detached).toBe(false);
    expect(r.slots).toEqual([BASE_SLOT - 2, BASE_SLOT - 1, BASE_SLOT]);
    expect(seq.slotOf('f')).toBe(BASE_SLOT + 1);
  });
});

describe('TurnSequence: a conflict resets the frame and is never silent', () => {
  it('detects an edited message: the new turn wants a slot the old one holds', () => {
    const seq = new TurnSequence();
    seq.observe(t('a', 'b', 'c', 'd'));
    const r = seq.observe(t('a', 'b', 'X')); // c was replaced by X
    expect(r.reset).toBe(true);
    expect(r.conflict).toMatch(/X/);
    expect(r.conflict).toMatch(/c/);
    expect(r.detached).toBe(false);
    expect(r.slots).toEqual([BASE_SLOT, BASE_SLOT + 1, BASE_SLOT + 2]); // the current window is the new base
    expect(seq.generation).toBe(1);
    expect(seq.conflictCount).toBe(1);
    expect(seq.slotOf('d')).toBeNull(); // old knowledge is gone
  });

  it('detects turns appearing in a different order', () => {
    const seq = new TurnSequence();
    seq.observe(t('a', 'b', 'c'));
    const r = seq.observe(t('b', 'a'));
    expect(r.reset).toBe(true);
    expect(r.conflict).toMatch(/order|position|slot/i);
    expect(seq.generation).toBe(1);
  });

  it('detects a known turn at a different distance from the anchor', () => {
    const seq = new TurnSequence();
    seq.observe(t('a', 'b', 'c', 'd'));
    const r = seq.observe(t('a', 'c')); // b vanished from between them
    expect(r.reset).toBe(true);
  });

  it('keeps counting conflicts across resets; generation counts resets', () => {
    const seq = new TurnSequence();
    seq.observe(t('a', 'b', 'c'));
    seq.observe(t('a', 'X'));
    seq.observe(t('a', 'Y'));
    expect(seq.generation).toBe(2);
    expect(seq.conflictCount).toBe(2);
  });

  it('numbers again from BASE_SLOT after a reset', () => {
    const seq = new TurnSequence();
    seq.observe(t('a', 'b', 'c'));
    seq.observe(t('b', 'a'));
    expect(seq.slotOf('b')).toBe(BASE_SLOT);
    expect(seq.slotOf('a')).toBe(BASE_SLOT + 1);
  });
});

// The Gemini app (v11, decision 9): the page keeps every turn it loads, so a turn missing from a
// non-empty window is gone, not scrolled away. Probe 3: a regenerate gives the answer's turn a new id;
// an edit replaces everything from the edited turn on.
describe('TurnSequence with keepsEverything: a replaced turn is quiet', () => {
  const keeps = () => new TurnSequence({ keepsEverything: true });

  it('lets a regenerated turn take the slot of the turn it replaced, with no conflict', () => {
    const seq = keeps();
    seq.observe(t('a', 'b', 'c'));
    const r = seq.observe(t('a', 'b', 'X')); // c regenerated as X
    expect(r).toEqual({ slots: [BASE_SLOT, BASE_SLOT + 1, BASE_SLOT + 2], detached: false, reset: false, conflict: null });
    expect(seq.slotOf('X')).toBe(BASE_SLOT + 2);
    expect(seq.slotOf('c')).toBeNull();
    expect(seq.generation).toBe(0);
    expect(seq.conflictCount).toBe(0);
  });

  it('frees the slot while the new turn is not numbered yet (it has no id, so the window is cut before it)', () => {
    const seq = keeps();
    seq.observe(t('a', 'b', 'c'));
    expect(seq.observe(t('a', 'b')).reset).toBe(false); // c removed, X still being written
    expect(seq.slotOf('c')).toBeNull();
    expect(seq.observe(t('a', 'b', 'X')).slots).toEqual([BASE_SLOT, BASE_SLOT + 1, BASE_SLOT + 2]);
    expect(seq.generation).toBe(0);
    expect(seq.conflictCount).toBe(0);
  });

  it('handles an edit that keeps the turns above it: the tail is replaced by one new turn', () => {
    const seq = keeps();
    seq.observe(t('a', 'b', 'c', 'd'));
    const r = seq.observe(t('a', 'b', 'Y')); // c edited: c and d removed, Y added
    expect(r.slots).toEqual([BASE_SLOT, BASE_SLOT + 1, BASE_SLOT + 2]);
    expect(r.reset).toBe(false);
    expect(seq.slotOf('d')).toBeNull();
    expect(seq.generation).toBe(0);
    expect(seq.conflictCount).toBe(0);
  });

  it('gives a turn back its slot when it is mounted again after leaving (same distance, same slot)', () => {
    const seq = keeps();
    seq.observe(t('a', 'b', 'c', 'd', 'e'));
    seq.observe(t('d', 'e')); // e.g. only the newest turns shown again
    expect(seq.slotOf('a')).toBeNull();
    const r = seq.observe(t('a', 'b', 'c', 'd', 'e')); // history loaded above again
    expect(r.slots).toEqual([0, 1, 2, 3, 4].map((i) => BASE_SLOT + i));
    expect(seq.generation).toBe(0);
  });

  it('still numbers history loaded above with lower slots', () => {
    const seq = keeps();
    seq.observe(t('c', 'd'));
    const r = seq.observe(t('a', 'b', 'c', 'd'));
    expect(r.slots).toEqual([BASE_SLOT - 2, BASE_SLOT - 1, BASE_SLOT, BASE_SLOT + 1]);
    expect(seq.generation).toBe(0);
  });

  it('places the first window at the base without calling it a restart', () => {
    const seq = keeps();
    const r = seq.observe(t('a', 'b'));
    expect(r).toEqual({ slots: [BASE_SLOT, BASE_SLOT + 1], detached: false, reset: false, conflict: null });
    expect(r.restarted).toBeUndefined();
    expect(seq.generation).toBe(0);
  });
});

describe('TurnSequence with keepsEverything: a window that overlaps nothing restarts quietly', () => {
  const keeps = () => new TurnSequence({ keepsEverything: true });

  it('restarts the frame at the base (the first message was edited: the whole chat was replaced)', () => {
    const seq = keeps();
    seq.observe(t('a', 'b', 'c'));
    const r = seq.observe(t('Z'));
    expect(r).toEqual({ slots: [BASE_SLOT], detached: false, reset: false, conflict: null, restarted: true });
    expect(seq.generation).toBe(1); // the old branch's rows are wiped
    expect(seq.conflictCount).toBe(0); // but no note: nothing is wrong
    expect(seq.slotOf('a')).toBeNull();
    expect(seq.slotOf('Z')).toBe(BASE_SLOT);
  });

  it('needs the new generation: history above the base would otherwise keep the old branch under low slots', () => {
    const seq = keeps();
    seq.observe(t('c', 'd'));
    seq.observe(t('a', 'b', 'c', 'd')); // a sits at BASE_SLOT - 2
    seq.observe(t('W')); // a edited: everything replaced
    expect(seq.slotOf('W')).toBe(BASE_SLOT);
    expect(seq.generation).toBe(1);
  });

  it('is never detached', () => {
    const seq = keeps();
    seq.observe(t('a', 'b'));
    expect(seq.observe(t('x', 'y')).detached).toBe(false);
  });
});

describe('TurnSequence with keepsEverything: what stays the same', () => {
  const keeps = () => new TurnSequence({ keepsEverything: true });

  it('ignores an empty window (the moment of a chat switch): nothing is forgotten or restarted', () => {
    const seq = keeps();
    seq.observe(t('a', 'b', 'c'));
    expect(seq.observe([])).toEqual({ slots: [], detached: false, reset: false, conflict: null });
    expect(seq.slotOf('a')).toBe(BASE_SLOT);
    expect(seq.observe(t('a', 'b', 'c')).slots).toEqual([BASE_SLOT, BASE_SLOT + 1, BASE_SLOT + 2]);
    expect(seq.generation).toBe(0);
  });

  it('keeps turns in a different order a loud conflict (what a redesign would look like)', () => {
    const seq = keeps();
    seq.observe(t('a', 'b', 'c'));
    const r = seq.observe(t('b', 'a'));
    expect(r.reset).toBe(true);
    expect(r.conflict).toMatch(/order/);
    expect(seq.generation).toBe(1);
    expect(seq.conflictCount).toBe(1);
  });

  it('keeps a known turn at a new distance a loud conflict (a turn vanished from the middle)', () => {
    const seq = keeps();
    seq.observe(t('a', 'b', 'c', 'd'));
    const r = seq.observe(t('a', 'c'));
    expect(r.reset).toBe(true);
    expect(seq.conflictCount).toBe(1);
  });

  it('treats a repeated turn id as detached and forgets nothing', () => {
    const seq = keeps();
    seq.observe(t('a', 'b'));
    const r = seq.observe(t('b', 'c', 'b'));
    expect(r.detached).toBe(true);
    expect(seq.slotOf('a')).toBe(BASE_SLOT);
    expect(seq.generation).toBe(0);
  });
});

// v11 review, Important 2: the numbered window is cut at the first unfinished turn, but the page
// holds every turn, so what is forgotten, what anchors the window and whether the chat was replaced
// are judged on the whole page (`page`, the window being its prefix; '' marks a turn with no id yet).
describe('TurnSequence with keepsEverything: the page, not only the numbered window, decides', () => {
  const keeps = () => new TurnSequence({ keepsEverything: true });

  it('history loaded above with an unfinished turn in it: anchored by a known turn below the cut, nothing restarts or moves', () => {
    const seq = keeps();
    seq.observe(t('c', 'd', 'e'));
    const r = seq.observe(t('a'), ['a', 'b', 'c', 'd', 'e']); // b still being written
    expect(r.slots).toEqual([BASE_SLOT - 2]);
    expect(r.detached).toBe(false);
    expect(r.reset).toBe(false);
    expect(r.restarted).toBeUndefined();
    expect(seq.generation).toBe(0);
    expect([seq.slotOf('c'), seq.slotOf('d'), seq.slotOf('e')]).toEqual([BASE_SLOT, BASE_SLOT + 1, BASE_SLOT + 2]);
    // once b finishes, everything is where it was
    expect(seq.observe(t('a', 'b', 'c', 'd', 'e')).slots).toEqual([-2, -1, 0, 1, 2].map((i) => BASE_SLOT + i));
    expect(seq.generation).toBe(0);
  });

  it('does not forget a known turn that is on the page below the cut', () => {
    const seq = keeps();
    seq.observe(t('a', 'b', 'c'));
    seq.observe(t('a'), ['a', 'b', 'c']); // b went unfinished again for a moment
    expect([seq.slotOf('b'), seq.slotOf('c')]).toEqual([BASE_SLOT + 1, BASE_SLOT + 2]);
  });

  it('still forgets a turn that has left the page while the window is cut (a regenerate being written)', () => {
    const seq = keeps();
    seq.observe(t('a', 'b', 'c'));
    const r = seq.observe(t('a', 'b'), ['a', 'b', '']); // c replaced by a turn with no id yet
    expect(r.slots).toEqual([BASE_SLOT, BASE_SLOT + 1]);
    expect(seq.slotOf('c')).toBeNull();
    expect(seq.generation).toBe(0);
  });

  it('restarts only when nothing on the page is known', () => {
    const seq = keeps();
    seq.observe(t('a', 'b', 'c'));
    const r = seq.observe(t('Z'), ['Z', '']);
    expect(r.restarted).toBe(true);
    expect(seq.generation).toBe(1);
    expect(seq.conflictCount).toBe(0);
  });

  it('keeps a known turn below the cut at another distance a loud conflict', () => {
    const seq = keeps();
    seq.observe(t('a', 'b', 'c'));
    const r = seq.observe(t('a'), ['a', 'c', 'b']);
    expect(r.reset).toBe(true);
    expect(seq.conflictCount).toBe(1);
  });

  it('treats a repeated id anywhere on the page as detached and forgets nothing', () => {
    const seq = keeps();
    seq.observe(t('a', 'b'));
    const r = seq.observe(t('a'), ['a', 'b', 'b']);
    expect(r.detached).toBe(true);
    expect(seq.slotOf('b')).toBe(BASE_SLOT + 1);
  });

  it('refuses a page the window is not the start of (a caller bug, never a guess)', () => {
    expect(() => keeps().observe(t('a', 'b'), ['b', 'a'])).toThrow(/prefix/);
  });
});

describe('TurnSequence without keepsEverything (ChatGPT) is unchanged', () => {
  it('still calls a replaced turn a conflict, and a window with no overlap detached', () => {
    const seq = new TurnSequence();
    seq.observe(t('a', 'b', 'c'));
    expect(seq.observe(t('a', 'b', 'X')).reset).toBe(true);
    expect(seq.observe(t('Q')).detached).toBe(true);
  });
});

describe('TurnSequence: windows it refuses to place', () => {
  it('treats a window with a repeated turn id as detached and stores nothing from it', () => {
    const seq = new TurnSequence();
    seq.observe(t('a', 'b'));
    const r = seq.observe(t('b', 'c', 'b'));
    expect(r.detached).toBe(true);
    expect(r.slots).toEqual([LOCAL_BASE, LOCAL_BASE + 1, LOCAL_BASE + 2]);
    expect(seq.slotOf('c')).toBeNull();
    expect(seq.conflictCount).toBe(0);
  });

  it('treats a window as detached rather than numbering below slot 0', () => {
    const seq = new TurnSequence({ baseSlot: 1 });
    seq.observe(t('a', 'b'));
    const r = seq.observe(t('x', 'y', 'z', 'a'));
    expect(r.detached).toBe(true);
    expect(seq.slotOf('x')).toBeNull();
  });

  it('treats a window as detached rather than numbering into the window-local range', () => {
    const seq = new TurnSequence({ baseSlot: LOCAL_BASE - 2 });
    seq.observe(t('a', 'b'));
    const r = seq.observe(t('b', 'c', 'd', 'e'));
    expect(r.detached).toBe(true);
    expect(seq.slotOf('e')).toBeNull();
  });
});

// ChatGPT keeps a turn mounted while a selection is in it, so a list can hold a far-off turn. The adapter
// cuts such a list into parts (heldTurns.ts); each part is consecutive, the parts are not.
describe('TurnSequence.observeParts: a list cut where turns are missing', () => {
  const ids = Array.from({ length: 12 }, (_, i) => `t${i + 1}`);
  const S = (n: number) => BASE_SLOT + n - 1; // turn n's slot when t1 was the first one seen

  it('one part is exactly observe', () => {
    const a = new TurnSequence();
    const b = new TurnSequence();
    for (const w of [t('a', 'b', 'c'), t('b', 'c', 'd'), t('x', 'y'), t('b', 'a'), []]) {
      expect(a.observeParts([w], 0)).toEqual(b.observe(w));
    }
    expect(a.generation).toBe(b.generation);
  });

  it('numbers each part on its own known turns, without a conflict', () => {
    const seq = new TurnSequence();
    seq.observe(ids.slice(0, 8));
    const r = seq.observeParts([t('t2'), t('t6', 't7', 't8', 't9')], 1);
    expect(r).toEqual({ slots: [S(2), S(6), S(7), S(8), S(9)], detached: false, reset: false, conflict: null });
    expect(seq.slotOf('t9')).toBe(S(9));
    expect(seq.generation).toBe(0);
  });

  it('detaches a part with no known turn, stores nothing of it, and keeps the other part', () => {
    const seq = new TurnSequence();
    seq.observe(t('t1', 't2', 't3'));
    const r = seq.observeParts([t('t2'), t('t6', 't7')], 1);
    expect(r.slots[0]).toBe(S(2));
    expect(r.slots.slice(1).every((s) => s >= LOCAL_BASE)).toBe(true);
    expect(r.slots[2]).toBe(r.slots[1]! + 1);
    expect(r).toMatchObject({ detached: false, reset: false });
    expect(seq.slotOf('t6')).toBeNull();
  });

  it('is detached as a whole only when no part is known, with a hole in the numbers at the cut', () => {
    const seq = new TurnSequence();
    seq.observe(t('a', 'b'));
    const r = seq.observeParts([t('p'), t('x', 'y')], 1);
    expect(r).toMatchObject({ detached: true, reset: false });
    expect(r.slots[1]! - r.slots[0]!).toBeGreaterThan(1); // never neighbours
    expect(r.slots[2]! - r.slots[1]!).toBe(1);
  });

  it('on the first list ever only the main part becomes the base', () => {
    const seq = new TurnSequence();
    const r = seq.observeParts([t('t2'), t('t6', 't7')], 1);
    expect(r.slots.slice(1)).toEqual([BASE_SLOT, BASE_SLOT + 1]);
    expect(r.slots[0]).toBeGreaterThanOrEqual(LOCAL_BASE);
    expect(seq.slotOf('t2')).toBeNull();
    // Scrolling back connects it, with the number it really has.
    seq.observe(t('t5', 't6'));
    expect(seq.observe(ids.slice(1, 5)).slots).toEqual([BASE_SLOT - 4, BASE_SLOT - 3, BASE_SLOT - 2, BASE_SLOT - 1]);
    expect(seq.conflictCount).toBe(0);
  });

  it.each([
    ['a known turn in the wrong order across the cut', [t('t6', 't7'), t('t2')]],
    ['parts whose numbers overlap', [t('t2', 'n1', 'n2', 'n3', 'n4', 'n5'), t('t7', 't8')]],
    ['an edit inside a part', [t('t2'), t('t6', 'X')]],
    ['a turn that vanished from inside a part', [t('t2'), t('t5', 't7')]],
  ])('%s is a conflict, and only the main part becomes the new base', (_name, parts) => {
    const seq = new TurnSequence();
    seq.observe(ids.slice(0, 5));
    seq.observe(ids.slice(4, 9)); // t1 to t9 known
    const main = 1;
    const r = seq.observeParts(parts, main);
    expect(r.reset).toBe(true);
    expect(r.conflict).toBeTruthy();
    expect(seq.conflictCount).toBe(1);
    const at = parts[0]!.length;
    expect(r.slots.slice(at)).toEqual(parts[1]!.map((_, i) => BASE_SLOT + i));
    expect(r.slots.slice(0, at).every((s) => s >= LOCAL_BASE)).toBe(true);
    expect(seq.slotOf(parts[0]![0]!)).toBeNull();
  });

  it('does not trust a list that holds the same turn twice, in whichever parts', () => {
    const seq = new TurnSequence();
    seq.observe(t('a', 'b', 'c'));
    expect(seq.observeParts([t('a'), t('c', 'a')], 1)).toMatchObject({ detached: true, reset: false });
    expect(seq.generation).toBe(0);
  });

  it('a held turn over a whole scroll: no wipe, and every turn placed keeps its true number', () => {
    const seq = new TurnSequence();
    for (let s = 0; s + 4 <= ids.length; s++) {
      const shown = ids.slice(s, s + 4);
      if (s < 2) seq.observe(shown); // t2 is in the window
      else if (s === 2) seq.observe(['t2', ...shown]); // t2 directly above it
      else seq.observeParts([['t2'], shown], 1);
    }
    ids.forEach((id, i) => expect(seq.slotOf(id)).toBe(BASE_SLOT + i));
    expect(seq.generation).toBe(0);
  });
});
